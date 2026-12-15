import { getSecurityPrincipal, requireOrganization } from '../lib/security';
import { getSupabaseClient, hasActiveSupabaseSession } from '../lib/supabase';
import { readInventoryPages } from './inventoryPagination';

export type InventoryKind = 'opening' | 'count' | 'purchase' | 'sale';
export type InventoryItem = { id: string; kind: 'stock' | 'service'; name: string; unit: string; quantity: string; value_paisa: number };
export type InventoryComponent = { service_id: string; item_id: string; quantity: string };
export type InventoryParty = { id: string; kind: 'customer' | 'vendor'; name: string };
export type InventoryAccount = { id: string; name: string };
export type InventoryDocument = {
  id: string;
  document_number: number;
  kind: InventoryKind;
  business_date: string;
  due_date: string | null;
  party_id: string | null;
  reference: string | null;
  note: string | null;
  total_paisa: number;
  cogs_paisa: number;
  paid_paisa: number;
  due_paisa: number;
  payment_revision: number;
  reversal_id: string | null;
  reversed_on: string | null;
  reversal_reason: string | null;
};
export type InventoryPayment = {
  id: string;
  account_id: string;
  document_id: string;
  amount_paisa: number;
  business_date: string;
  reverses_payment_id: string | null;
  reversal_reason: string | null;
};
export type InventoryLine = { id: string; item_name: string; item_unit: string; quantity: string; unit_price_paisa: number; total_paisa: number };
export type InventoryMovement = {
  id: string;
  item_id: string;
  line_id: string;
  quantity_change: string;
  value_change_paisa: number;
  reverses_movement_id: string | null;
};

export type InventoryMaterialUsage = { item_id: string; quantity: string };

export type InventoryDocumentInput = {
  kind: InventoryKind;
  business_date: string;
  due_date: string | null;
  party_id: string | null;
  reference: string;
  note: string;
  paid_paisa: number;
  account_id: string | null;
  lines: { item_id: string; quantity: string; unit_price_paisa: number; materials_used?: InventoryMaterialUsage[] }[];
};

export class InventoryWriteError extends Error {
  constructor(message: string, readonly uncertain: boolean) {
    super(message);
  }
}

async function connectedClient(shop: string) {
  const principal = requireOrganization(shop);
  const verify = () => {
    if (principal !== getSecurityPrincipal()) throw new Error('Your workspace changed. Open inventory again.');
  };
  if (!navigator.onLine || !(await hasActiveSupabaseSession(principal.id))) {
    throw new Error('Connect to Shop Pro to work with inventory.');
  }
  verify();
  return { client: getSupabaseClient(), verify };
}

export async function loadInventory(shop: string) {
  const { client, verify } = await connectedClient(shop);
  const pageSize = 500;
  async function all<T>(table: string, columns: string, activeOnly = false): Promise<T[]> {
    const rows: T[] = [];
    for (let from = 0; ; from += pageSize) {
      let query = client.from(table).select(columns).eq('organization_id', shop);
      if (activeOnly) query = query.eq('is_active', true);
      const { data, error } = await query.order('id').range(from, from + pageSize - 1);
      verify();
      if (error) throw new Error(error.message);
      rows.push(...data as unknown as T[]);
      if (data.length < pageSize) return rows;
    }
  }
  const [items, components, parties, accounts] = await Promise.all([
    all<InventoryItem>('inventory_items', 'id,kind,name,unit,quantity::text,value_paisa'),
    all<InventoryComponent>('inventory_components', 'service_id,item_id,quantity::text'),
    all<InventoryParty>('inventory_parties', 'id,kind,name'),
    all<InventoryAccount>('payment_accounts', 'id,name', true),
  ]);
  for (const records of [items, parties, accounts]) records.sort((a, b) => a.name.localeCompare(b.name));
  return { items, components, parties, accounts };
}

export type InventoryCatalog = Awaited<ReturnType<typeof loadInventory>>;
export type DocumentFilter = 'activity' | 'receivable' | 'payable';

export async function loadInventoryDocuments(shop: string, filter: DocumentFilter, page: number) {
  const { client, verify } = await connectedClient(shop);
  let query = client.from('inventory_document_balances').select('*').eq('organization_id', shop);
  if (filter !== 'activity') query = query.eq('kind', filter === 'receivable' ? 'sale' : 'purchase').gt('due_paisa', 0);
  const pageSize = 25;
  const { data, error } = await query.order('business_date', { ascending: false })
    .order('document_number', { ascending: false }).range(page * pageSize, (page + 1) * pageSize);
  verify();
  if (error) throw new Error(error.message);
  return { documents: data.slice(0, pageSize) as InventoryDocument[], more: data.length > pageSize };
}

export async function loadInventoryDetail(shop: string, documentId: string) {
  const { client, verify } = await connectedClient(shop);
  const [document, lines, payments] = await Promise.all([
    client.from('inventory_document_balances').select('*').eq('organization_id', shop).eq('id', documentId).single(),
    readInventoryPages<InventoryLine>((from, to) => client.from('inventory_lines').select('id,item_name,item_unit,quantity::text,unit_price_paisa,total_paisa', { count: 'exact' })
      .eq('organization_id', shop).eq('document_id', documentId).order('id').range(from, to), verify),
    readInventoryPages<InventoryPayment & { payment_accounts: { name: string } | null }>((from, to) => client.from('inventory_payments')
      .select('id,account_id,document_id,amount_paisa,business_date,reverses_payment_id,reversal_reason,payment_accounts(name)', { count: 'exact' })
      .eq('organization_id', shop).eq('document_id', documentId).order('business_date', { ascending: false }).order('created_at', { ascending: false }).order('id').range(from, to)
      .returns<(InventoryPayment & { payment_accounts: { name: string } | null })[]>(), verify),
  ]);
  verify();
  if (document.error) throw new Error(document.error.message);
  const movements = await readInventoryPages<InventoryMovement>((from, to) => client.from('inventory_movements')
    .select('id,line_id,item_id,quantity_change::text,value_change_paisa,reverses_movement_id,inventory_lines!inner(document_id)', { count: 'exact' })
    .eq('organization_id', shop).eq('inventory_lines.document_id', documentId).order('id').range(from, to), verify);
  const fresh = await client.from('inventory_document_balances').select('payment_revision,reversal_id')
    .eq('organization_id', shop).eq('id', documentId).single();
  verify();
  if (fresh.error || fresh.data.payment_revision !== document.data.payment_revision || fresh.data.reversal_id !== document.data.reversal_id) {
    throw new Error('Inventory history changed while loading. Please retry.');
  }
  return {
    document: document.data as InventoryDocument,
    lines,
    payments,
    movements,
  };
}

export async function loadInventoryCashActivity(shop: string, date: string) {
  const { client, verify } = await connectedClient(shop);
  const { data, error } = await client.from('inventory_payments')
    .select('id,amount_paisa,business_date,reverses_payment_id,inventory_documents(kind,document_number),payment_accounts(name)')
    .eq('organization_id', shop).eq('business_date', date)
    .order('created_at', { ascending: false }).order('id').limit(6);
  verify();
  if (error) throw new Error(error.message);
  return data as unknown as (Pick<InventoryPayment, 'id' | 'amount_paisa' | 'reverses_payment_id'> & {
    inventory_documents: Pick<InventoryDocument, 'kind' | 'document_number'> | null;
    payment_accounts: { name: string } | null;
  })[];
}

async function writeInventory(shop: string, rpc: string, args: Record<string, unknown>, key: string) {
  const { client, verify } = await connectedClient(shop);
  verify();
  const { data, error } = await client.rpc(rpc, { target_shop: shop, ...args });
  try { verify(); } catch {
    throw new InventoryWriteError('Your workspace changed after submission. Reopen the original shop to verify this posting.', true);
  }
  if (error) {
    if (error.code === '23505') throw new InventoryWriteError('A record with this name or reference already exists.', false);
    const returnedByDatabase = /^(?:[0-9A-Z]{5})$/.test(error.code);
    throw new InventoryWriteError(error.message || 'Shop Pro could not confirm the inventory posting.', !returnedByDatabase);
  }
  if (data !== key) throw new InventoryWriteError('Shop Pro could not verify the posting receipt.', true);
}

export function saveInventoryItem(shop: string, key: string, input: {
  kind: InventoryItem['kind']; name: string; unit: string; recipe: { item_id: string; quantity: string }[];
}) {
  return writeInventory(shop, 'save_inventory_item', {
    item_key: key, item_kind: input.kind, item_name: input.name, item_unit: input.unit, recipe: input.recipe,
  }, key);
}

export function saveInventoryParty(shop: string, key: string, kind: InventoryParty['kind'], name: string) {
  return writeInventory(shop, 'save_inventory_party', { party_key: key, party_kind: kind, party_name: name }, key);
}

export function recordInventoryDocument(shop: string, key: string, payload: InventoryDocumentInput) {
  const rpc = payload.lines.some(line => line.materials_used !== undefined)
    ? 'record_inventory_sale_with_materials' : 'record_inventory_document';
  return writeInventory(shop, rpc, { document_key: key, payload }, key);
}

export function recordInventoryPayment(shop: string, key: string, document: string, account: string, date: string, amount: number) {
  return writeInventory(shop, 'record_inventory_payment', {
    payment_key: key, target_document: document, target_account: account, paid_on: date, paid_amount: amount,
  }, key);
}


export function reverseInventoryDocument(shop: string, key: string, document: string, reason: string, paymentRevision: number) {
  return writeInventory(shop, 'reverse_inventory_document', {
    reversal_key: key, target_document: document, reason, expected_payment_revision: paymentRevision,
  }, key);
}

export function reverseInventoryPayment(shop: string, key: string, payment: string, reason: string) {
  return writeInventory(shop, 'reverse_inventory_payment', {
    reversal_key: key, target_payment: payment, reason,
  }, key);
}

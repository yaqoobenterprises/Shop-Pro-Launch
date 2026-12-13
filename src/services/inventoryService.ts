import { requireOrganization } from '../lib/security';
import { getSupabaseClient, hasActiveSupabaseSession } from '../lib/supabase';

export type InventoryKind = 'opening' | 'count' | 'purchase' | 'sale' | 'use';
export type InventoryItem = { id: string; kind: 'stock' | 'service'; name: string; unit: string; quantity: string; value_paisa: number };
export type InventoryComponent = { service_id: string; item_id: string; quantity: string };
export type InventoryParty = { id: string; kind: 'customer' | 'vendor'; name: string; active?: boolean };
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
  advance_applied_paisa?: number;
  due_paisa: number;
  payment_revision: number;
  reversal_id: string | null;
  reversed_on: string | null;
  reversal_reason: string | null;
};
function readInventoryDocument(record: InventoryDocument & { stock_use?: boolean }): InventoryDocument {
  return record.stock_use ? { ...record, kind: 'use' } : record;
}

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

export type InventoryDocumentInput = {
  kind: InventoryKind;
  business_date: string;
  due_date: string | null;
  party_id: string | null;
  reference: string;
  note: string;
  paid_paisa: number;
  account_id: string | null;
  lines: { item_id: string; quantity: string; unit_price_paisa: number }[];
};

export class InventoryWriteError extends Error {
  constructor(message: string, readonly uncertain: boolean) {
    super(message);
  }
}

async function connectedClient(shop: string) {
  const { id } = requireOrganization(shop);
  if (!navigator.onLine || !(await hasActiveSupabaseSession(id))) {
    throw new Error('Connect to Shop Pro to work with inventory.');
  }
  return getSupabaseClient();
}

export async function loadInventory(shop: string) {
  const client = await connectedClient(shop);
  const pageSize = 500;
  async function all<T>(table: string, columns: string, activeOnly = false): Promise<T[]> {
    const rows: T[] = [];
    for (let from = 0; ; from += pageSize) {
      let query = client.from(table).select(columns).eq('organization_id', shop);
      if (activeOnly) query = query.eq('is_active', true);
      const { data, error } = await query.order('id').range(from, from + pageSize - 1);
      if (error) throw new Error(error.message);
      rows.push(...data as unknown as T[]);
      if (data.length < pageSize) return rows;
    }
  }
  const [items, components, parties, accounts] = await Promise.all([
    all<InventoryItem>('inventory_items', 'id,kind,name,unit,quantity::text,value_paisa'),
    all<InventoryComponent>('inventory_components', 'service_id,item_id,quantity::text'),
    all<InventoryParty>('inventory_parties', 'id,kind,name,active'),
    all<InventoryAccount>('payment_accounts', 'id,name', true),
  ]);
  for (const records of [items, parties, accounts]) records.sort((a, b) => a.name.localeCompare(b.name));
  return { items, components, parties, accounts };
}

export type InventoryCatalog = Awaited<ReturnType<typeof loadInventory>>;
export type DocumentFilter = 'activity' | 'receivable' | 'payable';

export async function loadInventoryDocuments(shop: string, filter: DocumentFilter, page: number, partyId?: string) {
  const client = await connectedClient(shop);
  let query = client.from('inventory_document_balances').select('*').eq('organization_id', shop);
  if (partyId) query = query.eq('party_id', partyId);
  if (filter !== 'activity') query = query.eq('kind', filter === 'receivable' ? 'sale' : 'purchase').gt('due_paisa', 0);
  const pageSize = 25;
  const { data, error } = await query.order('business_date', { ascending: false })
    .order('document_number', { ascending: false }).range(page * pageSize, (page + 1) * pageSize);
  if (error) throw new Error(error.message);
  return { documents: (data.slice(0, pageSize) as InventoryDocument[]).map(readInventoryDocument), more: data.length > pageSize };
}

export interface OutstandingInventory {
  receivables: { count: number; amount: number };
  payables: { count: number; amount: number };
}

export async function loadInventoryOutstanding(shop: string, partyId?: string): Promise<OutstandingInventory> {
  const client = await connectedClient(shop);
  const totals = { receivables: { count: 0, amount: 0n }, payables: { count: 0, amount: 0n } };
  const size = 500;
  for (let offset = 0; ; offset += size) {
    const query = client.from('inventory_document_balances').select('kind,due_paisa')
      .eq('organization_id', shop).in('kind', ['sale', 'purchase']).gt('due_paisa', 0);
    if (partyId) query.eq('party_id', partyId);
    const { data, error } = await query.order('id').range(offset, offset + size - 1);
    if (error) throw new Error(error.message);
    for (const row of data) {
      if (!Number.isSafeInteger(row.due_paisa)) throw new Error('An inventory balance could not be verified.');
      const total = row.kind === 'sale' ? totals.receivables : totals.payables;
      total.count++;
      total.amount += BigInt(row.due_paisa);
    }
    if (data.length < size) break;
  }
  if (Object.values(totals).some(total => total.amount > BigInt(Number.MAX_SAFE_INTEGER))) {
    throw new Error('Outstanding balances exceed the supported amount range.');
  }
  return {
    receivables: { count: totals.receivables.count, amount: Number(totals.receivables.amount) },
    payables: { count: totals.payables.count, amount: Number(totals.payables.amount) },
  };
}

export async function loadInventoryDetail(shop: string, documentId: string) {
  const client = await connectedClient(shop);
  const [document, lines, payments] = await Promise.all([
    client.from('inventory_document_balances').select('*').eq('organization_id', shop).eq('id', documentId).single(),
    client.from('inventory_lines').select('id,item_name,item_unit,quantity::text,unit_price_paisa,total_paisa')
      .eq('organization_id', shop).eq('document_id', documentId).order('id'),
    client.from('inventory_payments').select('id,account_id,document_id,amount_paisa,business_date,reverses_payment_id,reversal_reason,payment_accounts(name)')
      .eq('organization_id', shop).eq('document_id', documentId).order('business_date', { ascending: false }).order('created_at', { ascending: false }).order('id').limit(100),
  ]);
  const failure = document.error || lines.error || payments.error;
  if (failure) throw new Error(failure.message);
  const rawLines = lines.data as InventoryLine[];
  const { data, error } = await client.from('inventory_movements')
    .select('id,line_id,item_id,quantity_change::text,value_change_paisa,reverses_movement_id')
    .eq('organization_id', shop).in('line_id', rawLines.map(line => line.id)).order('reverses_movement_id', { nullsFirst: false }).order('id').limit(100);
  if (error) throw new Error(error.message);
  return {
    document: readInventoryDocument(document.data as InventoryDocument),
    lines: rawLines,
    payments: payments.data as unknown as (InventoryPayment & { payment_accounts: { name: string } | null })[],
    movements: data as InventoryMovement[],
  };
}

type InventoryItemMovement = Pick<InventoryMovement, 'id' | 'quantity_change' | 'value_change_paisa' | 'reverses_movement_id'> & {
  inventory_lines: { inventory_documents: Pick<InventoryDocument, 'business_date' | 'document_number'> | null } | null;
  inventory_document_reversals: { business_date: string } | null;
};

export async function loadInventoryItemHistory(shop: string, itemId: string) {
  const client = await connectedClient(shop);
  const history: InventoryItemMovement[] = [];
  const size = 500;
  // Movements inherit their business date from the posted document or its reversal.
  for (let offset = 0; ; offset += size) {
    const { data, error } = await client.from('inventory_movements')
      .select('id,quantity_change::text,value_change_paisa,reverses_movement_id,inventory_lines(inventory_documents(business_date,document_number)),inventory_document_reversals(business_date)')
      .eq('organization_id', shop).eq('item_id', itemId).order('id').range(offset, offset + size - 1);
    if (error) throw new Error(error.message);
    history.push(...data as unknown as InventoryItemMovement[]);
    if (data.length < size) break;
  }
  const date = (row: InventoryItemMovement) => row.inventory_document_reversals?.business_date || row.inventory_lines?.inventory_documents?.business_date || '';
  return history.sort((a, b) => date(b).localeCompare(date(a))
    || (b.inventory_lines?.inventory_documents?.document_number ?? 0) - (a.inventory_lines?.inventory_documents?.document_number ?? 0));
}

export async function loadInventoryCashActivity(shop: string, date: string) {
  const client = await connectedClient(shop);
  const { data, error } = await client.from('inventory_payments')
    .select('id,amount_paisa,business_date,reverses_payment_id,inventory_documents(kind,document_number),payment_accounts(name)')
    .eq('organization_id', shop).eq('business_date', date)
    .order('created_at', { ascending: false }).order('id').limit(6);
  if (error) throw new Error(error.message);
  return data as unknown as (Pick<InventoryPayment, 'id' | 'amount_paisa' | 'reverses_payment_id'> & {
    inventory_documents: Pick<InventoryDocument, 'kind' | 'document_number'>;
    payment_accounts: { name: string } | null;
  })[];
}

async function writeInventory(shop: string, rpc: string, args: Record<string, unknown>, key: string) {
  const client = await connectedClient(shop);
  const { data, error } = await client.rpc(rpc, { target_shop: shop, ...args });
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
  return writeInventory(shop, 'record_inventory_document', { document_key: key, payload }, key);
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

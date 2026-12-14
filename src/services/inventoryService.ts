import { postDurably } from './postingOutbox';
import { readDevice, writeDevice } from './durableStore';
import { requireOrganization } from '../lib/security';
import { getSupabaseClient, hasActiveSupabaseSession } from '../lib/supabase';

export type InventoryKind = 'opening' | 'count' | 'purchase' | 'sale' | 'use';
export type InventoryItem = { id: string; kind: 'stock' | 'service'; name: string; unit: string; quantity: string; value_paisa: number; selling_price_paisa?: number; minimum_quantity?: string; purchase_unit?: string; purchase_factor?: string; last_purchase_paisa?: number };
export type InventoryComponent = { service_id: string; item_id: string; quantity: string };
export type InventoryParty = { id: string; kind: 'customer' | 'vendor'; name: string; phone?: string; active?: boolean };
export type InventoryAccount = { id: string; name: string; is_default?: boolean; type?: string };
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
export type InventoryLine = { id: string; item_id?: string; materials_used?: InventoryMaterialUsage[]; item_name: string; item_unit: string; quantity: string; unit_price_paisa: number; total_paisa: number };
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
  correction?: { document_id: string; payment_revision: number; reason: string };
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
  const { id } = requireOrganization(shop);
  if (!navigator.onLine || !(await hasActiveSupabaseSession(id))) {
    throw new Error('Connect to Shop Pro to work with inventory.');
  }
  return getSupabaseClient();
}

export async function loadInventory(shop: string): Promise<InventoryCatalog> {
  requireOrganization(shop);
  if (!navigator.onLine) {
    const cached = await readDevice<InventoryCatalog>('cache', `catalog:${shop}`);
    if (!cached) throw new Error('Connect once to load your items before working offline.');
    return { ...cached, cached: true };
  }
  const client = await connectedClient(shop);
  const pageSize = 500;
  async function all<T>(table: string, columns: string, activeOnly = false): Promise<T[]> {
    const rows: T[] = [];
    for (let from = 0; ; from += pageSize) {
      let query = client.from(table).select(columns).eq('organization_id', shop);
      if (activeOnly) query = query.eq(table === 'inventory_parties' ? 'active' : 'is_active', true);
      const { data, error } = await query.order('id').range(from, from + pageSize - 1);
      if (error) throw new Error(error.message);
      rows.push(...data as unknown as T[]);
      if (data.length < pageSize) return rows;
    }
  }
  const [items, components, parties, accounts] = await Promise.all([
    all<InventoryItem>('shop_item_catalog', 'id,kind,name,unit,quantity::text,value_paisa,selling_price_paisa,minimum_quantity::text,purchase_unit,purchase_factor::text,last_purchase_paisa'),
    all<InventoryComponent>('inventory_components', 'service_id,item_id,quantity::text'),
    all<InventoryParty>('inventory_parties', 'id,kind,name,active', true),
    all<InventoryAccount>('payment_accounts', 'id,name,is_default,type', true),
  ]);
  for (const records of [items, parties, accounts]) records.sort((a, b) => a.name.localeCompare(b.name));
  const catalog = { items, components, parties, accounts, cached: false };
  await writeDevice('cache', `catalog:${shop}`, catalog);
  return catalog;
}

export type InventoryCatalog = { items: InventoryItem[]; components: InventoryComponent[]; parties: InventoryParty[]; accounts: InventoryAccount[]; cached?: boolean };
export type DocumentFilter = 'activity' | 'receivable' | 'payable';

export async function loadInventoryDocuments(shop: string, filter: DocumentFilter, page: number) {
  const client = await connectedClient(shop);
  let query = client.from('inventory_document_balances').select('*').eq('organization_id', shop);
  if (filter !== 'activity') query = query.eq('kind', filter === 'receivable' ? 'sale' : 'purchase').gt('due_paisa', 0);
  const pageSize = 25;
  const { data, error } = await query.order('business_date', { ascending: false })
    .order('document_number', { ascending: false }).range(page * pageSize, (page + 1) * pageSize);
  if (error) throw new Error(error.message);
  return { documents: data.slice(0, pageSize) as InventoryDocument[], more: data.length > pageSize };
}

export async function loadInventoryDetail(shop: string, documentId: string) {
  const client = await connectedClient(shop);
  const [document, lines, payments] = await Promise.all([
    client.from('inventory_document_balances').select('*').eq('organization_id', shop).eq('id', documentId).single(),
    client.from('inventory_lines').select('id,item_id,item_name,item_unit,quantity::text,unit_price_paisa,total_paisa')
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
    document: document.data as InventoryDocument,
    lines: rawLines,
    payments: payments.data as unknown as (InventoryPayment & { payment_accounts: { name: string } | null })[],
    movements: data as InventoryMovement[],
  };
}

export async function loadInventoryCashActivity(shop: string, date: string) {
  const client = await connectedClient(shop);
  const { data, error } = await client.from('inventory_payments')
    .select('id,amount_paisa,business_date,reverses_payment_id,inventory_documents(kind,document_number),payment_accounts(name)')
    .eq('organization_id', shop).eq('business_date', date)
    .order('created_at', { ascending: false }).order('id').limit(6);
  if (error) throw new Error(error.message);
  return data as unknown as (Pick<InventoryPayment, 'id' | 'amount_paisa' | 'reverses_payment_id'> & {
    inventory_documents: Pick<InventoryDocument, 'kind' | 'document_number'> | null;
    payment_accounts: { name: string } | null;
  })[];
}

async function writeInventory(shop: string, rpc: string, args: Record<string, unknown>, key: string) {
  requireOrganization(shop);
  await postDurably(shop, key, rpc, { target_shop: shop, ...args });
}

export function saveInventoryItem(shop: string, key: string, input: {
  kind: InventoryItem['kind']; name: string; unit: string; recipe: { item_id: string; quantity: string }[]; settings?: { selling_price_paisa: number; minimum_quantity: string; purchase_unit: string; purchase_factor: string };
}) {
  return writeInventory(shop, input.settings ? 'save_shop_item' : 'save_inventory_item', {
    item_key: key, item_kind: input.kind, item_name: input.name, item_unit: input.unit, recipe: input.recipe, ...(input.settings ? {settings: input.settings} : {}),
  }, key);
}

export function saveInventoryParty(shop: string, key: string, kind: InventoryParty['kind'], name: string, phone = '') {
  return writeInventory(shop, 'save_shop_party', { party_key: key, party_kind: kind, party_name: name, party_phone: phone }, key);
}

export function recordInventoryDocument(shop: string, key: string, payload: InventoryDocumentInput) {
  const rpc = payload.correction ? 'correct_shop_document' : 'record_shop_document';
  return writeInventory(shop, rpc, { document_key: key, payload }, key);
}

export function recordInventoryPayment(shop: string, key: string, document: string, account: string, date: string, amount: number) {
  return writeInventory(shop, 'record_inventory_payment', {
    payment_key: key, target_document: document, target_account: account, paid_on: date, paid_amount: amount,
  }, key);
}


export function reverseInventoryDocument(shop: string, key: string, document: string, reason: string, paymentRevision: number) {
  return writeInventory(shop, 'reverse_shop_document', {
    reversal_key: key, target_document: document, reason, expected_payment_revision: paymentRevision,
  }, key);
}

export function reverseInventoryPayment(shop: string, key: string, payment: string, reason: string) {
  return writeInventory(shop, 'reverse_inventory_payment', {
    reversal_key: key, target_payment: payment, reason,
  }, key);
}

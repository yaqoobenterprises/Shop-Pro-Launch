import { getSecurityPrincipal, requireOrganization } from '../lib/security';
import { getSupabaseClient, hasActiveSupabaseSession } from '../lib/supabase';
import { durableStore,writeWorkBatch } from './durableStore';
export const OUTBOX_CHANGED = 'shop-pro:outbox-changed';
export type Posting = {
  draftKey?: string; key: string; shop: string; user: string; requestId: string; rpc: string; args: Record<string, unknown>;
  status: 'pending' | 'failed'; error?: string; createdAt: number;
};
const allowed = new Set(['record_inventory_document', 'record_inventory_sale_with_materials', 'record_shop_document', 'correct_shop_document',
  'record_inventory_payment', 'reverse_shop_document', 'reverse_inventory_document', 'reverse_inventory_payment', 'save_inventory_item',
  'save_shop_party', 'save_inventory_party', 'save_shop_item', 'party_write', 'settle_party_due', 'record_business_bill', 'record_ticket_booking']);
const changed = () => window.dispatchEvent(new Event(OUTBOX_CHANGED));
export async function pendingPostings(): Promise<Posting[]> {
  const principal = getSecurityPrincipal();
  if (!principal) return [];
  const rows = await durableStore<Posting[]>('outbox', 'readonly', store => store.getAll());
  return rows.filter(row => row.shop === principal.organizationId && row.user === principal.id).sort((a,b) => a.createdAt-b.createdAt);
}
async function store(row: Posting) {
  await durableStore('outbox', 'readwrite', records => records.put(row, row.key)); changed();
}
export async function queuePosting(shop: string, requestId: string, rpc: string, args: Record<string, unknown>, draft?:{key:string;value:unknown}) {
  const principal = requireOrganization(shop);
  if (!allowed.has(rpc)) throw new Error('Unsupported offline operation.');
  const key = `${shop}:${principal.id}:${rpc}:${requestId}`;
  const existing = await durableStore<Posting | undefined>('outbox', 'readonly', records => records.get(key));
  if (existing) {
    if (JSON.stringify(existing.args) !== JSON.stringify(args)) throw new Error('This request already has different details.');
    if(draft){await writeWorkBatch([{store:"outbox",key,value:{...existing,draftKey:draft.key}},{store:"drafts",key:draft.key,value:draft.value}]);changed();}
    return existing;
  }
  const row: Posting = { key, shop, user: principal.id, rpc, args, requestId, status: 'pending', createdAt: Date.now(), ...(draft?{draftKey:draft.key}:{}) };
  if(draft){await writeWorkBatch([{store:"outbox",key,value:row},{store:"drafts",key:draft.key,value:draft.value}]);changed();}else await store(row);
  return row;
}
async function send(row: Posting) {
  const principal = getSecurityPrincipal();
  if (!principal || principal.id !== row.user || principal.organizationId !== row.shop || !navigator.onLine) return false;
  if (!(await hasActiveSupabaseSession(row.user))) return false;
  try {
    const { data, error } = await getSupabaseClient().rpc(row.rpc, row.args);
    if (error) throw new Error(error.message || 'Posting rejected. Retry after checking the entry.');
    // Inventory and ticket RPCs return the stable receipt; party RPCs return a contact or operation receipt.
    if (row.rpc !== 'party_write' && data !== row.requestId) throw new Error('Posting receipt could not be verified. Retry uses the same reference.');
    await writeWorkBatch([{store:'outbox',key:row.key,remove:true},...(row.draftKey?[{store:'drafts' as const,key:row.draftKey,remove:true}]:[])]);changed();
    window.dispatchEvent(new Event('shop-pro:local-ledger-change'));
    return true;
  } catch (error) {
    await store({ ...row, status: 'failed', error: error instanceof Error ? error.message : 'Posting failed.' });
    return false;
  }
}
let flushing: Promise<void> | undefined;
export function flushPostings(retryFailed = false): Promise<void> {
  if (flushing) return flushing;
  const replay = async () => {
    for (const row of await pendingPostings()) {
      if (row.status === 'failed' && !retryFailed) break;
      // Stop at the first unconfirmed entry: stock chronology is significant.
      if (!(await send(row))) break;
    }
  };
  flushing=Promise.resolve(typeof navigator.locks !== 'undefined' ? navigator.locks.request('shop-pro-posting-sync',replay) : replay()).then(()=>undefined).finally(()=>{flushing=undefined;});
  return flushing;
}
export async function postDurably(shop: string, requestId: string, rpc: string, args: Record<string, unknown>) {
  const row = await queuePosting(shop, requestId, rpc, args);
  await flushPostings(true);
  const remaining = (await pendingPostings()).find(entry => entry.key === row.key);
  if (remaining?.status === 'failed') throw new Error(remaining.error);
  if(remaining && navigator.onLine) throw new Error('Saved on device. Reconnect or sign in to sync pending entries.');
  // Offline returns after commit to IndexedDB. UI explicitly reports pending rather than posted.
}

/** A selected supporting entry can be retried; server stock/date guards still apply. */
export async function retryPosting(key: string) {
 const row=(await pendingPostings()).find(entry=>entry.key===key);
 if(row) await send(row);
}

export async function restorePostings(rows: Posting[]): Promise<number> {
 const principal=getSecurityPrincipal();
 if(!principal)throw new Error('Sign in before restoring pending work.');
 for(const row of rows)if(row.shop!==principal.organizationId||row.user!==principal.id||!allowed.has(row.rpc)
   || (row.args.target_shop!==row.shop&&row.args.p_org!==row.shop))throw new Error('Pending work belongs to another shop or user.');
 let restored=0;
 const current=new Set((await pendingPostings()).map(row=>row.key));
 for(const row of rows){
  const entry=await queuePosting(row.shop,row.requestId,row.rpc,row.args);
  if(!current.has(entry.key)){await store({...entry,createdAt:row.createdAt,status:row.status,error:row.error});restored++;}
 }
 return restored;
}

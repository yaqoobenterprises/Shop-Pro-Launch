import { requireOrganization } from '../lib/security';
import { getSupabaseClient, hasActiveSupabaseSession } from '../lib/supabase';
import { postDurably } from './postingOutbox';
export type Party = { id: string; name: string; phone: string; kind: 'CUSTOMER' | 'SUPPLIER'; active: boolean; version: number; dueMinor: string; advanceMinor: string; overdueMinor: string };
export type PartyDocument = { id: string; kind: string; date: string; dueDate: string | null; amountMinor: string; remainingMinor: string; reference: string; stockLinked: boolean; voidedAt: string | null };
export type Cursor = { at?: string; name?: string; id: string };
export type PartyStatement = { contact: Party; documents: PartyDocument[]; payments: { id: string; amountMinor: string; date: string; accountName: string; voidedAt: string | null; stockDocumentId?: string | null; opening?:boolean }[]; documentsMore: boolean; paymentsMore: boolean; documentsCursor: Cursor; paymentsCursor: Cursor };
export async function readParties<T>(shop: string, query: Record<string, unknown>): Promise<T> {
  const principal=requireOrganization(shop);
  if (!navigator.onLine || !(await hasActiveSupabaseSession(principal.id))) throw new Error('Connect to view live udhaar.');
  const { data, error } = await getSupabaseClient().rpc('party_read', { p_org: shop, p_query: query });
  if(error) throw new Error(error.message); return data as T;
}
export type PartyPage = { rows: Party[]; hasMore: boolean; cursor: Cursor; summary: { dueMinor: string; overdueMinor: string } };
export const settlePartyDue = (shop: string, key: string, input: { party_id: string; amount: string; date: string; account_id: string }) =>
  postDurably(shop, key, 'settle_party_due', { target_shop: shop, payment_key: key, payload: input });
export const partyOperation = (shop: string, key: string, action: string, data: Record<string, unknown>) =>
  postDurably(shop, key, 'party_write', { p_org: shop, p_operation: key, p_action: action, p_data: data });
export const recordBusinessBill = (shop: string, key: string, payload: Record<string, unknown>) =>
  postDurably(shop, key, 'record_business_bill', { target_shop: shop, document_key: key, payload });
export const recordTicket = (shop: string, key: string, payload: Record<string, unknown>) =>
  postDurably(shop, key, 'record_ticket_booking', { target_shop: shop, document_key: key, payload });

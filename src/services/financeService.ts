import { requireOrganization, getSecurityPrincipal } from '../lib/security';
import { getSupabaseClient } from '../lib/supabase';
import { requireAuthoritativeCloudRead } from './ledgerReadPolicy';
import type { FinanceCommand, FinancePayload, FinanceReceipt, FinanceReport, FinanceStatus, FinancePage, FinanceStatement } from '../types/finance';
import { rememberActiveBooks } from './financeCutoverState';

export class FinanceRequestError extends Error {
  constructor(message: string, public readonly definitive: boolean) { super(message); this.name = 'FinanceRequestError'; }
}
async function rpc<T>(organizationId: string, name: string, args: FinancePayload): Promise<T> {
  const principal = requireOrganization(organizationId);
  await requireAuthoritativeCloudRead(principal, 'business books');
  if (getSecurityPrincipal()?.id !== principal.id || getSecurityPrincipal()?.organizationId !== organizationId) throw new FinanceRequestError('Account changed. Reopen this work after signing in.', false);
  const { data, error } = await getSupabaseClient().rpc(name, { p_org: organizationId, ...args });
  if (error) throw new FinanceRequestError(error.message, /^(P0001|22\w{3}|23\w{3}|42501|40001|40P01)$/.test(error.code || ''));
  if (getSecurityPrincipal()?.id !== principal.id || getSecurityPrincipal()?.organizationId !== organizationId) throw new FinanceRequestError('Account changed while the request was running. Check the saved draft receipt.', false);
  return data as T;
}
export const financeService = {
  status: async (org: string) => { const status = await rpc<FinanceStatus>(org, 'finance_workspace', { p_section: 'STATUS', p_query: {} }); if (status.state === 'ACTIVE') rememberActiveBooks(org); return status; },
  page: <T>(org: string, section: string, query: FinancePayload = {}) => rpc<FinancePage<T>>(org, 'finance_workspace', { p_section: section, p_query: query }),
  query: <T>(org: string, section: string, query: FinancePayload = {}) => rpc<T>(org, 'finance_workspace', { p_section: section, p_query: query }),
  initialize: (org: string, cutover: string, fiscalMonth: number) => rpc(org, 'finance_initialize', { p_cutover: cutover, p_fiscal_month: fiscalMonth }),
  saveRecord: <T>(org: string, kind: string, data: FinancePayload, id: string | null = null, version: number | null = null) => rpc<T>(org, 'finance_save_record', { p_kind: kind, p_id: id, p_version: version, p_data: data }),
  report: (org: string, from: string, to: string) => rpc<FinanceReport>(org, 'finance_report', { p_from: from, p_to: to }),
  statement: (org: string, mode: string, target: string, from: string, to: string) => rpc<FinanceStatement>(org, 'finance_statement', { p_mode: mode, p_target: target, p_from: from, p_to: to }),
  legacySnapshot: <T>(org: string, filter: FinancePayload) => rpc<T>(org, 'legacy_transaction_snapshot', { p_filter: filter }),
  receipt: async (org: string, operation: string) => (await rpc<{ receipt: FinanceReceipt | null }>(org, 'finance_workspace', { p_section: 'RECEIPT', p_query: { id: operation } })).receipt,
  cancel: (org: string, operation: string, reason: string) => rpc<{ status: 'CANCELLED' | 'POSTED'; receipt?: FinanceReceipt }>(org, 'finance_cancel_operation', { p_operation: operation, p_reason: reason }),
  post: async (org: string, operation: string, command: FinanceCommand, kind: string, payload: FinancePayload) => {
    const endpoint = { trade: 'finance_post_trade', payment: 'finance_post_payment', control: 'finance_post_control', return: 'finance_post_return', reverse: 'finance_reverse', period: 'finance_period_control', bookingRefund: 'finance_refund_booking', balanceAdjust: 'finance_adjust_balance' }[command];
    const args: FinancePayload = { p_operation: operation, p_payload: payload };
    if (!['reverse', 'bookingRefund'].includes(command)) args.p_kind = kind;
    const receipt = await rpc<FinanceReceipt>(org, endpoint, args);
    if (!receipt || receipt.organizationId !== org || receipt.operationId !== operation || !receipt.id || !/^-?\d+$/.test(receipt.totalMinor)) {
      throw new FinanceRequestError('The posting acknowledgement could not be verified. Retry this saved operation.', false);
    }
    return receipt;
  },
};

import { getSupabaseClient } from '../lib/supabase';
import { getSecurityPrincipal, requireOrganization } from '../lib/security';
import { requireAuthoritativeCloudRead } from './ledgerReadPolicy';
import type { PartyAction, PartyContact, PartyPage, PartyStatement } from '../types/parties';
import type { LedgerAccount } from '../types/ledger';

export class PartyRequestError extends Error {
  constructor(message: string, public definitive: boolean) { super(message); this.name = 'PartyRequestError'; }
}
async function rpc<T>(org: string, name: string, args: Record<string, unknown>): Promise<T> {
  const principal = requireOrganization(org);
  await requireAuthoritativeCloudRead(principal, 'customer and supplier records');
  const unchanged = () => getSecurityPrincipal()?.id === principal.id && getSecurityPrincipal()?.organizationId === org;
  if (!unchanged()) throw new PartyRequestError('Account changed. Reopen Customers or Suppliers.', false);
  const { data, error } = await getSupabaseClient().rpc(name, { p_org: org, ...args });
  if (error) {
    const unavailable = error.code === 'PGRST202' || error.code === '42883';
    throw new PartyRequestError(unavailable ? 'This shop needs an update before Customers and Suppliers can be used.' : error.message,
      unavailable || /^(P0001|22\w{3}|23\w{3}|42501)$/.test(error.code || ''));
  }
  if (!unchanged()) throw new PartyRequestError('Account changed while saving. Sign back in to confirm the same operation.', false);
  return data as T;
}
function amounts(value: unknown): boolean {
  const row = value as Record<string, unknown> | null;
  return Boolean(row && ['dueMinor', 'advanceMinor', 'overdueMinor'].every(key => typeof row[key] === 'string' && /^\d+$/.test(row[key] as string)));
}
function contact(value: PartyContact): boolean {
  return Boolean(value?.id && typeof value.name === 'string' && ['CUSTOMER', 'SUPPLIER'].includes(value.kind) && amounts(value));
}
export const partyService = {
  outstanding: async (org: string) => {
    const result = await rpc<Record<'receivables' | 'payables', { amount: string; count: number }>>(
      org, 'party_read', { p_query: { obligations: true } },
    );
    for (const key of ['receivables', 'payables'] as const) {
      if (!result?.[key] || !/^\d+$/.test(result[key].amount) || !Number.isSafeInteger(result[key].count)) {
        throw new Error('Outstanding balances could not be verified.');
      }
    }
    return result;
  },
  accounts: async (org: string) => {
    const result = await rpc<Pick<LedgerAccount, 'id' | 'name' | 'is_default'>[]>(org, 'party_read', { p_query: { accounts: true } });
    if (!Array.isArray(result) || result.some(row => !row?.id || typeof row.name !== 'string')) throw new Error('Payment accounts could not be verified. Please retry.');
    return result;
  },
  list: async (org: string, query: Record<string, unknown>) => {
    const result = await rpc<PartyPage>(org, 'party_read', { p_query: query });
    if (!result || !Array.isArray(result.rows) || !result.rows.every(contact) || !amounts(result.summary) || typeof result.hasMore !== 'boolean') {
      throw new Error('Customer and supplier balances could not be verified. Please retry.');
    }
    return result;
  },
  statement: async (org: string, partyId: string, query: Record<string, unknown> = {}) => {
    const result = await rpc<PartyStatement>(org, 'party_read', { p_query: { ...query, partyId } });
    if (!result || !contact(result.contact) || result.contact.id !== partyId || !amounts(result.summary) ||
      !Array.isArray(result.documents) || !Array.isArray(result.payments) || [...result.documents, ...result.payments].some(row =>
        !row?.id || typeof row.amountMinor !== 'string' || !/^\d+$/.test(row.amountMinor) || typeof row.remainingMinor !== 'string' || !/^\d+$/.test(row.remainingMinor))) {
      throw new Error('This statement could not be verified. Please retry.');
    }
    return result;
  },
  write: async (org: string, operation: string, action: PartyAction, data: Record<string, unknown>) => {
    const result = await rpc<PartyContact>(org, 'party_write', {
      p_operation: operation, p_action: action, p_data: data,
    });
    if (!contact(result)) {
      throw new PartyRequestError('The save acknowledgement could not be verified. Retry the saved operation.', false);
    }
    return result;
  },
};

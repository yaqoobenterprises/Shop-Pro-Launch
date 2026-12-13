import { getSecurityPrincipal, requireOrganization } from '../../lib/security';
import { getSupabaseClient } from '../../lib/supabase';
import { requireAuthoritativeCloudRead } from '../../services/ledgerReadPolicy';

export interface LedgerPeriod { from: string; to: string }
export interface AccountingAccount {
  code: string; accountNumber: string; name: string; kind: string; openingMinor: string;
  debitMinor: string; creditMinor: string; closingMinor: string;
}
export interface JournalRow {
  id: string; date: string; source: string; sourceId: string; description: string;
  party: string | null; debit: string; credit: string; debitCode: string; creditCode: string; debitNumber: string; creditNumber: string; amountMinor: string;
}
interface JournalPage { rows: JournalRow[]; hasMore: boolean }
type Cursor = Pick<JournalRow, 'date' | 'id'>;
const integer = (amount: unknown) => typeof amount === 'string' && /^-?\d+$/.test(amount);

async function getAccounting<T>(shop: string, filters: Record<string, unknown>): Promise<T> {
  const principal = requireOrganization(shop);
  await requireAuthoritativeCloudRead(principal, 'the general ledger');
  const { data, error } = await getSupabaseClient().rpc('shop_accounting_read', { p_org: shop, p_query: filters });
  const current = getSecurityPrincipal();
  if (current?.id !== principal.id || current.organizationId !== principal.organizationId) throw new Error('Sign in again to view this ledger.');
  if (error) throw new Error('The ledger could not load. Reconnect and retry.');
  return data as T;
}

export async function loadTrialBalance(shop: string, period: LedgerPeriod) {
  const result = await getAccounting<{ accounts: AccountingAccount[] }>(shop, { ...period, mode: 'trial' });
  if (!Array.isArray(result?.accounts) || result.accounts.some(account =>
    !account.code || !account.name || ![account.openingMinor, account.debitMinor, account.creditMinor, account.closingMinor].every(integer))) {
    throw new Error('The trial balance could not be verified.');
  }
  return result.accounts;
}

export async function loadJournal(shop: string, period: LedgerPeriod, account?: string, after?: Cursor) {
  const result = await getAccounting<JournalPage>(shop, { ...period, mode: 'journal', account, after });
  if (!Array.isArray(result?.rows) || result.rows.some(row => !row.id || !integer(row.amountMinor)) || (result.hasMore && !result.rows.length)) {
    throw new Error('The journal could not be verified.');
  }
  return result;
}

export async function readFullJournal(shop: string, period: LedgerPeriod, account?: string) {
  const rows: JournalRow[] = [];
  let cursor: Cursor | undefined;
  for (;;) {
    const page = await loadJournal(shop, period, account, cursor);
    rows.push(...page.rows);
    if (!page.hasMore) return rows;
    const last = page.rows.at(-1)!;
    if (last.id === cursor?.id) throw new Error('The export could not be verified.');
    cursor = { id: last.id, date: last.date };
  }
}


interface PerformanceBucket {
  date: string; incomeMinor: string; expenseMinor: string; count: number;
}

export async function loadAccountingPerformance(shop: string, period: LedgerPeriod) {
  const result = await getAccounting<{
    grain: 'day' | 'month' | 'year'; incomeMinor: string; expenseMinor: string; netMinor: string; buckets: PerformanceBucket[];
  }>(shop, { ...period, mode: 'performance' });
  if (!result || ![result.incomeMinor, result.expenseMinor, result.netMinor].every(integer)
    || !Array.isArray(result.buckets) || result.buckets.some(bucket =>
      !bucket.date || !integer(bucket.incomeMinor) || !integer(bucket.expenseMinor))) {
    throw new Error('Profit and loss could not be verified.');
  }
  return result;
}

import { getSecurityPrincipal, type SecurityPrincipal } from '../lib/security';
import { getSupabaseClient, hasConfiguredCloudSession } from '../lib/supabase';
import { readMonthlySummary, summarizeQueuedMonth } from '../lib/ledgerSummary';
import type { MonthlySummary } from '../types/ledger';
import { getOfflineQueue, type QueuedTransaction } from './offlineQueue';
import { isDemoOrganization, requireAuthoritativeCloudRead, type LedgerReadOptions } from './ledgerReadPolicy';

async function readCloudSummaries(
  year: number, month: number | undefined, options: LedgerReadOptions, principal: SecurityPrincipal, verify: () => void,
): Promise<MonthlySummary[] | null> {
  const connected = await hasConfiguredCloudSession(principal.id);
  verify();
  if (!connected) return null;
  let query = getSupabaseClient().from('view_monthly_summary').select('*').eq('year', year);
  if (month !== undefined) query = query.eq('month', month);
  // Only transport/database errors can use the legacy device fallback. Invalid
  // authoritative money or a changed identity must never become plausible totals.
  const result = await query.order('month', { ascending: true }).then(
    response => response,
    error => ({ data: null, error }),
  );
  verify();
  if (result.error) {
    if (options.requireCloudSource) throw new Error('Shop Pro could not retrieve the summary from the cloud.', { cause: result.error });
    return null;
  }
  if (!Array.isArray(result.data)) throw new Error('Monthly summaries could not be verified.');
  const summaries = result.data.map(row => readMonthlySummary(row, year, month));
  if (new Set(summaries.map(row => row.month)).size !== summaries.length) throw new Error('Duplicate monthly summaries could not be verified.');
  return summaries.length || options.requireCloudSource ? summaries : null;
}

export async function getMonthlyLedgerSummary(year: number, month: number, options: LedgerReadOptions = {}): Promise<MonthlySummary | null> {
  const principal = getSecurityPrincipal();
  if (options.requireCloudSource) await requireAuthoritativeCloudRead(principal, 'monthly ledger summaries');
  if (!principal) return null;
  const verify = () => { if (principal !== getSecurityPrincipal()) throw new Error('Your workspace changed while loading the monthly summary.'); };
  verify();
  if (!isDemoOrganization(principal.organizationId)) {
    const summaries = await readCloudSummaries(year, month, options, principal, verify);
    verify();
    if (summaries) return summaries[0] ?? null;
  }
  if (options.requireCloudSource) return null;
  const prefix = `${year}-${String(month).padStart(2, '0')}`;
  const queue = (await getOfflineQueue()).filter(tx =>
    tx.organizationId === principal.organizationId && tx.createdBy === principal.id && tx.businessDate.startsWith(prefix),
  );
  verify();
  return queue.length ? summarizeQueuedMonth(year, month, queue) : null;
}

export async function getYearlyLedgerSummary(year: number, options: LedgerReadOptions = {}): Promise<MonthlySummary[]> {
  const principal = getSecurityPrincipal();
  if (options.requireCloudSource) await requireAuthoritativeCloudRead(principal, 'yearly ledger summaries');
  if (!principal) return [];
  const verify = () => { if (principal !== getSecurityPrincipal()) throw new Error('Your workspace changed while loading yearly summaries.'); };
  verify();
  const isDemo = isDemoOrganization(principal.organizationId);
  if (!isDemo) {
    const summaries = await readCloudSummaries(year, undefined, options, principal, verify);
    verify();
    if (summaries) return summaries;
  }
  if (options.requireCloudSource || !isDemo) return [];
  const queue = await getOfflineQueue();
  verify();
  const months = new Map<number, QueuedTransaction[]>();
  for (const tx of queue) {
    if (tx.organizationId !== principal.organizationId || tx.createdBy !== principal.id || !tx.businessDate.startsWith(`${year}-`)) continue;
    const month = Number(tx.businessDate.slice(5, 7));
    if (!Number.isInteger(month) || month < 1 || month > 12) throw new Error('Monthly summary period could not be verified.');
    const rows = months.get(month) ?? [];
    rows.push(tx);
    months.set(month, rows);
  }
  return [...months].sort(([left], [right]) => left - right).map(([month, rows]) => summarizeQueuedMonth(year, month, rows));
}

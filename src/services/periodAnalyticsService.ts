import { getSupabaseClient } from '../lib/supabase';
import { getSecurityPrincipal } from '../lib/security';
import { buildReportCategoryBreakdown, buildReportTrend, calculateReportTotals, profitEventsToRecords, type ProfitEvent, type ReportCategoryBucket, type ReportTrendBucket } from '../lib/reportAnalytics';
import {calculateSales} from "../lib/profitEvents";
import type { Transaction } from '../types/ledger';
import { ledgerService } from './ledgerService';
import { isDemoOrganization, requireAuthoritativeCloudRead } from './ledgerReadPolicy';
interface Filter { startDate: string; endDate: string; type?: Transaction['type'] | 'all'; categoryId?: string }
export interface PeriodAnalytics { totals: ReturnType<typeof calculateReportTotals> & {sales_paisa?:number;costs_complete?:boolean}; trend: ReportTrendBucket[]; categories: ReportCategoryBucket[]; records?: Transaction[]; source?: 'live' | 'demo' }
/** Overview, Reports and monthly summaries use the same economic events and integer-money kernel. */
export async function loadPeriodAnalytics(filter: Filter): Promise<PeriodAnalytics> {
  const principal = getSecurityPrincipal();
  const isDemo = isDemoOrganization(principal?.organizationId);
  let records: Transaction[];
  if (isDemo) {
    records = await ledgerService.getAllFilteredTransactions({ ...filter, status: 'active' });
  } else {
    await requireAuthoritativeCloudRead(principal, 'profit analytics');
    const { data, error } = await getSupabaseClient().rpc('shop_period_events', {
      target_shop: principal!.organizationId, start_date: filter.startDate, end_date: filter.endDate,
    });
    if (error) throw new Error('Profit unavailable. Check the shop workflow migration and retry.', { cause: error });
    if (!Array.isArray(data)) throw new Error('Profit returned an incomplete response.');
    records = profitEventsToRecords(data as ProfitEvent[]);
  }
  records = records.filter(row => (!filter.type || filter.type === 'all' || row.type === filter.type)
    && (!filter.categoryId || filter.categoryId === 'all' || row.category_id === filter.categoryId));
  return { records, source: isDemo ? 'demo' : 'live', totals: {...calculateReportTotals(records),sales_paisa:calculateSales(records),costs_complete:!records.some(row=>row.legacy_cost_unknown)},
    trend: buildReportTrend(records, filter.startDate, filter.endDate), categories: buildReportCategoryBreakdown(records) };
}

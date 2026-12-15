import type { Transaction } from "../types/ledger";
import type { ReportCategoryBucket, ReportTrendBucket, calculateReportTotals } from "../lib/reportAnalytics";
import { loadReportSnapshot } from "./reportsV2Service";

interface Filter { startDate: string; endDate: string; type?: Transaction["type"] | "all"; categoryId?: string }
export interface PeriodAnalytics {
  totals: ReturnType<typeof calculateReportTotals>;
  trend: ReportTrendBucket[];
  categories: ReportCategoryBucket[];
  records?: Transaction[];
}

export async function loadPeriodAnalytics(filter: Filter): Promise<PeriodAnalytics> {
  const { report, demoRecords } = await loadReportSnapshot({
    fromDate: filter.startDate, toDate: filter.endDate, type: filter.type ?? "all",
    categoryId: filter.categoryId ?? "all", accountId: "all",
  }, "auto", null);
  return { totals: report.totals, trend: report.trend, categories: report.categories,
    ...(demoRecords ? { records: demoRecords } : {}) };
}

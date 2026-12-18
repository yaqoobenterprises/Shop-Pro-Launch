import { readCashbookRows, readCashbookReport, verifyCashbookRevision, MAX_DETAILED_ROWS } from "./cashbookReadService";
import { ledgerService } from "./ledgerService";
import { getSecurityPrincipal } from "../lib/security";
import { isDemoOrganization } from "./ledgerReadPolicy";
import { buildReportCategoryBreakdown, buildReportTrend, calculateReportTotals, getTrendGrouping, type TrendGrouping } from "../lib/reportAnalytics";
import { daysInRange, validRange, type DateRange } from "../lib/reportPeriods";
import { assertReportBreakdowns, assertReportTotals } from "../lib/reportReconciliation";
import type { Transaction } from "../types/ledger";
export type ReportScope = DateRange & { type: Transaction["type"] | "all"; categoryId: string; accountId: string };
export type ReportGrouping = TrendGrouping | "auto";
const toFilters = (scope: ReportScope) => ({
  startDate: scope.fromDate || undefined, endDate: scope.toDate, type: scope.type,
  categoryId: scope.categoryId, accountId: scope.accountId, status: "active" as const,
});
export async function loadReportRecords(scope:ReportScope, revision?:string) {
  const principal=getSecurityPrincipal();
  const records = revision !== undefined ? await readCashbookRows(toFilters(scope), revision)
    : await ledgerService.getAllFilteredTransactions(toFilters(scope),
      isDemoOrganization(principal?.organizationId) ? {} : { requireCloudSource: true });
  if(records.some(r=>r.status!=="active" || (scope.fromDate && r.business_date<scope.fromDate) || r.business_date>scope.toDate || (scope.type!=="all"&&r.type!==scope.type) || (scope.categoryId!=="all"&&r.category_id!==scope.categoryId) || (scope.accountId!=="all"&&r.account_id!==scope.accountId) || !Number.isSafeInteger(r.amount_paisa))) throw new Error("Report returned inconsistent records. Please retry.");
  if(new Set(records.map(r=>r.id)).size!==records.length) throw new Error("Report records changed during loading. Please retry.");
  return records;
}
export function summarizeReport(records:Transaction[],scope:ReportScope,requested:ReportGrouping) {
  const fromDate=scope.fromDate||records.reduce((earliest,r)=>r.business_date<earliest?r.business_date:earliest,scope.toDate);
  const range={fromDate,toDate:scope.toDate};
  const days=daysInRange(range);
  const grouping=requested==="auto" || (requested==="day"&&days>366) || (requested==="week"&&days>1461) ? getTrendGrouping(fromDate,scope.toDate):requested;
  const totals=calculateReportTotals(records);
  const categories=buildReportCategoryBreakdown(records);
  const trend=buildReportTrend(records,fromDate,scope.toDate,grouping);
  for(const row of [totals,...categories,...trend]) for(const [key,value] of Object.entries(row)) if((key.endsWith("_paisa")||key.endsWith("_count"))&&!Number.isSafeInteger(value)) throw new Error("Report exceeds supported amount precision.");
  return {range,grouping,totals,categories,trend};
}
export function assertSameRecords(previous:Transaction[],fresh:Transaction[]) {
  const signature=(r:Transaction)=>JSON.stringify([r.id,r.updated_at,r.business_date,r.device_entry_time,r.type,r.amount_paisa,r.category_id,r.category_name,r.account_id,r.account_name,r.adjustment_dir,r.raw_text,r.note,r.source_kind,r.customer_id,r.supplier_id]);
  const old=new Map(previous.map(r=>[r.id,signature(r)]));
  if(previous.length!==fresh.length||fresh.some(r=>old.get(r.id)!==signature(r))) throw new Error("Report changed during export. Refresh and try again.");
}

type Report = ReturnType<typeof summarizeReport>;

export interface ReportSnapshot {
  revision: string | null;
  asOf: string;
  report: Report;
  comparison: Report | null;
  demoRecords?: Transaction[];
}

function verifyReport(report: Report): Report {
  const fields = Object.keys(calculateReportTotals([]));
  if (!report?.range?.fromDate || !report.range.toDate || !["day", "week", "month"].includes(report.grouping) ||
      !report.totals || !fields.every(key => Number.isSafeInteger(report.totals[key as keyof Report["totals"]])) ||
      !Array.isArray(report.categories) || !Array.isArray(report.trend)) {
    throw new Error("The report amount, date range or precision could not be verified.");
  }
  if (!validRange(report.range, report.range.toDate)) throw new Error("Report dates could not be reconciled.");
  const emptyTrend = buildReportTrend([], report.range.fromDate, report.range.toDate, report.grouping);
  assertReportBreakdowns(report.totals, report.trend, report.categories, new Set(emptyTrend.map(point => point.key)));
  const points = new Map(report.trend.map(row => [row.key, row]));
  const trend = emptyTrend.map(point => ({ ...point, ...points.get(point.key) }));
  return { ...report, trend };
}

export async function loadReportSnapshot(scope: ReportScope, grouping: ReportGrouping, previous: ReportScope | null): Promise<ReportSnapshot> {
  if (isDemoOrganization(getSecurityPrincipal()?.organizationId)) {
    const [records, prior] = await Promise.all([loadReportRecords(scope), previous ? loadReportRecords(previous) : []]);
    return {
      revision: null, asOf: new Date().toISOString(), demoRecords: records,
      report: summarizeReport(records, scope, grouping), comparison: previous ? summarizeReport(prior, previous, "auto") : null,
    };
  }
  const data = await readCashbookReport(toFilters(scope), grouping, previous ? toFilters(previous) : null);
  return { revision: data.revision, asOf: data.asOf, report: verifyReport(data.report),
    comparison: previous ? verifyReport(data.comparison) : null };
}

export async function reportExportRows(scope: ReportScope, snapshot: ReportSnapshot, summaryOnly: boolean) {
  if (summaryOnly && snapshot.revision !== null) {
    await verifyCashbookRevision(snapshot.revision);
    return [];
  }
  if (snapshot.report.totals.transaction_count > MAX_DETAILED_ROWS) {
    throw new Error("Choose a smaller date range or a summary export for more than 100,000 entries.");
  }
  const records = await loadReportRecords(scope, snapshot.revision ?? undefined);
  if (snapshot.demoRecords) assertSameRecords(snapshot.demoRecords, records);
  if (records.length !== snapshot.report.totals.transaction_count) throw new Error("The report changed. Refresh before exporting.");
  assertReportTotals(calculateReportTotals(records), snapshot.report.totals);
  return records;
}

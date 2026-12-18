import { useEffect, useRef, useState } from "react";
import { getRegionLocale } from "../../regional/format";
import { formatPaisa } from '../../lib/money';
import { Plus } from "lucide-react";
import { useDrilldown } from "../../context/DrilldownContext";
import { useApp } from "../../context/AppContext";
import { useBusinessDate } from "../../hooks/useBusinessDate";
import { WorkspacePageHeader } from "../layout/WorkspacePageHeader";
import { OverviewCategories } from "./OverviewPanels";
import { OverviewTrend } from "./OverviewTrend";
import { useOverviewData } from "./useOverviewData";
import { MonthlyOverviewMetrics } from "./MonthlyOverviewMetrics";
import { OverviewAccountChart } from "./OverviewAccountChart";
import "./overview-workspace.css";

export function LedgerDashboardView() {
  const { startNewEntry, setCurrentView } = useApp();
  const drilldown = useDrilldown();
  const today = useBusinessDate();
  const monthStart = `${today.slice(0, 7)}-01`;
  const range = new Intl.DateTimeFormat(getRegionLocale(), {
    day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
  }).formatRange(new Date(monthStart), new Date(today));
  const heading = useRef<HTMLHeadingElement>(null);
  const data = useOverviewData(false, monthStart, today);
  const [periodEntered, setPeriodEntered] = useState(false);
  useEffect(() => { if (!data.loading && !data.error && data.summary) setPeriodEntered(true); }, [data.loading, data.error, data.summary]);
  const summary = data.loading || data.error ? null : data.summary;
  const retry = async (read: () => Promise<unknown>) => {
    await read();
    if (document.activeElement === document.body) heading.current?.focus();
  };

  return <div className="sp-workspace-page overview-workspace">
    <WorkspacePageHeader view="dashboard" headingRef={heading} description={range}
      actions={<button type="button" className="button button-primary overview-mobile-entry" onClick={startNewEntry}><Plus size={16} />New entry</button>} />
    {(data.refreshing || data.accountsRefreshing) && <span className="sr-only" role="status">Updating previously loaded balances and totals.</span>}
    <MonthlyOverviewMetrics totals={summary} trend={data.trend} loading={data.loading} error={data.error} onRetry={() => void retry(data.loadPeriod)} onOpen={drilldown ? kind => drilldown.open({ view: kind === "count" ? "sales" : "reports", type: kind === "income" || kind === "expense" ? kind : "all", fromDate: monthStart, toDate: today }) : undefined} />
    {summary && Boolean(summary.credit_sales_paisa || summary.customer_receipts_paisa) && <p className="text-sm text-text-muted">Income includes {formatPaisa(summary.credit_sales_paisa ?? 0)} in credit sales. Customer payments / advances: {formatPaisa(summary.customer_receipts_paisa ?? 0)}; excluded from income.</p>}

    {summary && Boolean(summary.credit_bills_paisa || summary.supplier_payments_paisa) && <p className="text-sm text-text-muted">Credit expenses: {formatPaisa(summary.credit_bills_paisa ?? 0)}; payable payments: {formatPaisa(summary.supplier_payments_paisa ?? 0)}, excluded from expenses.</p>}
    {summary && Boolean(summary.loan_lent_paisa || summary.loan_borrowed_paisa) && <p className="text-sm text-text-muted">Cash lent: {formatPaisa(summary.loan_lent_paisa ?? 0)} · Cash borrowed: {formatPaisa(summary.loan_borrowed_paisa ?? 0)}. Excluded from profit.</p>}
    <div className="overview-analysis">
      <OverviewTrend animateEntrance={!periodEntered} rows={data.trend} loading={data.loading}
        unavailable={Boolean(data.error || data.trendError)}
        range={range}
        onRetry={() => void retry(data.loadPeriod)} />
      <OverviewAccountChart accounts={data.accounts} loading={data.accountsLoading} error={data.accountsError}
        onRetry={() => void retry(data.loadAccounts)} onOpen={() => setCurrentView("accounts")} onAccount={drilldown ? accountId => drilldown.open({ view: "sales", accountId }) : undefined} />
    </div>
    {data.categoriesError ? <section className="overview-panel"><div className="overview-panel-head"><h2>Category breakdown</h2></div><p className="overview-state"><span aria-label="Categories unavailable">—</span> <button type="button" aria-label="Retry categories" className="overview-link" onClick={() => void retry(data.loadCategories)}>Retry</button></p></section> : <div className="overview-breakdowns">
      <OverviewCategories animateEntrance={!periodEntered} type="income" rows={data.categories} total={summary?.income_paisa}
        loading={data.categoriesLoading} error={data.categoriesError} onRetry={() => void retry(data.loadCategories)} />
      <OverviewCategories animateEntrance={!periodEntered} type="expense" rows={data.categories} total={summary?.expense_paisa}
        loading={data.categoriesLoading} error={data.categoriesError} onRetry={() => void retry(data.loadCategories)} />
    </div>}
  </div>;
}

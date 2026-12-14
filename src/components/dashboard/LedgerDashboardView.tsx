import { useRef } from "react";
import { Plus } from "lucide-react";
import { useDrilldown } from "../../context/DrilldownContext";
import { useApp } from "../../context/AppContext";
import { getKarachiBusinessDate } from "../../lib/dates";
import { WorkspacePageHeader } from "../layout/WorkspacePageHeader";
import { OverviewCategories } from "./OverviewPanels";
import { OverviewTrend, overviewTrendRange, useDailyOverviewTrend } from "./OverviewTrend";
import { useOverviewData } from "./useOverviewData";
import { MonthlyOverviewMetrics } from "./MonthlyOverviewMetrics";
import { OverviewAccountChart } from "./OverviewAccountChart";
import "./overview-workspace.css";

export function LedgerDashboardView() {
  const { startNewEntry, setCurrentView } = useApp();
  const drilldown = useDrilldown();
  const today = getKarachiBusinessDate();
  const heading = useRef<HTMLHeadingElement>(null);
  const data = useOverviewData(true, today, today);
  const rolling = useDailyOverviewTrend(today, data.comparisonVersion);
  const summary = data.loading || data.error ? null : data.summary;
  const partial = summary && "is_partial" in summary && summary.is_partial;
  const retry = async (read: () => Promise<unknown>) => {
    await read();
    if (document.activeElement === document.body) heading.current?.focus();
  };

  return <div className="sp-workspace-page overview-workspace">
    <WorkspacePageHeader view="dashboard" headingRef={heading}
      actions={<button type="button" className="button button-primary overview-mobile-entry" onClick={startNewEntry}><Plus size={16} />New entry</button>} />
    <MonthlyOverviewMetrics today={today} version={data.comparisonVersion} onOpen={drilldown ? kind => drilldown.open({ view: kind === "count" ? "sales" : "reports", type: kind === "income" || kind === "expense" ? kind : "all", fromDate: `${today.slice(0, 7)}-01`, toDate: today }) : undefined} />
    {(data.error || partial) && <section className="overview-activity" aria-label="Today's category status">
      {data.error && <p className="overview-state" role="alert">Totals unavailable. <button className="overview-link" type="button" onClick={() => void retry(data.loadPeriod)}>Retry totals</button></p>}
      {partial && <p className="overview-state" role="status">Device totals · May include pending entries</p>}
    </section>}

    <div className="overview-analysis">
      <OverviewTrend rows={rolling.rows || []} loading={!rolling.rows && !rolling.error}
        unavailable={Boolean(rolling.error)}
        range={overviewTrendRange(rolling.rows || [], "Last 7 days")}
        onRetry={rolling.retry} />
      <OverviewAccountChart accounts={data.accounts} loading={data.accountsLoading} error={data.accountsError}
        onRetry={() => void retry(data.loadAccounts)} onOpen={() => setCurrentView("accounts")} onAccount={drilldown ? accountId => drilldown.open({ view: "sales", accountId }) : undefined} />
    </div>
    {data.categoriesError ? <section className="overview-panel"><div className="overview-panel-head"><h2>Category breakdown</h2></div><p className="overview-state" role="alert">Categories unavailable. <button type="button" className="overview-link" onClick={() => void retry(data.loadCategories)}>Retry categories</button></p></section> : <div className="overview-breakdowns">
      <OverviewCategories type="income" rows={data.categories} total={summary?.income_paisa}
        loading={data.categoriesLoading} error={data.categoriesError} onRetry={() => void retry(data.loadCategories)} />
      <OverviewCategories type="expense" rows={data.categories} total={summary?.expense_paisa}
        loading={data.categoriesLoading} error={data.categoriesError} onRetry={() => void retry(data.loadCategories)} />
    </div>}
  </div>;
}

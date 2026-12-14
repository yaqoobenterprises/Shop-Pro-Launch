import { useRef } from "react";
import { Plus } from "lucide-react";
import { useApp } from "../../context/AppContext";
import { getKarachiBusinessDate } from "../../lib/dates";
import { WorkspacePageHeader } from "../layout/WorkspacePageHeader";
import { OverviewExpenseDonut, OverviewCashPosition, OverviewCategories, OverviewValue } from "./OverviewPanels";
import { OverviewTrend, overviewTrendRange, useDailyOverviewTrend } from "./OverviewTrend";
import { useOverviewData } from "./useOverviewData";
import "./overview-workspace.css";

const metricLabels = [
  { key: "income_paisa", label: "Income", kind: "income" },
  { key: "expense_paisa", label: "Expenses", kind: "expense" },
  { key: "net_profit_paisa", label: "Net result", kind: "net" },
] as const;

export function LedgerDashboardView() {
  const { startNewEntry, setCurrentView } = useApp();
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
    <OverviewCashPosition accounts={data.accounts} loading={data.accountsLoading} error={data.accountsError}
      onRetry={() => void retry(data.loadAccounts)} onOpen={() => setCurrentView("accounts")} />

    <section className="overview-activity" aria-label="Today’s Cash Book totals">
      {data.error && <p className="overview-state" role="alert">Totals unavailable. <button className="overview-link" type="button" onClick={() => void retry(data.loadPeriod)}>Retry totals</button></p>}
      {partial && <p className="overview-state" role="status">Device totals · May include pending entries</p>}
      <div className="overview-kpis" aria-busy={data.loading}>
        {metricLabels.map(({ key, label, kind }) => <div className="overview-kpi" data-kind={kind} key={key}>
          <span>{label}</span><OverviewValue amount={summary?.[key]} />
        </div>)}
        <div className="overview-kpi"><span>Entries</span><strong className="overview-value">{summary?.transaction_count.toLocaleString() ?? "—"}</strong></div>
      </div>
    </section>

    <div className="overview-analysis">
      <OverviewTrend rows={rolling.rows || []} loading={!rolling.rows && !rolling.error}
        unavailable={Boolean(rolling.error)}
        range={overviewTrendRange(rolling.rows || [], "Last 7 days")}
        onRetry={rolling.retry} />
      <OverviewExpenseDonut rows={data.categories} total={summary?.expense_paisa} loading={data.categoriesLoading} error={data.categoriesError} onRetry={() => void retry(data.loadCategories)} />
    </div>
    {!data.categoriesError && <div className="overview-breakdowns">
      <OverviewCategories type="income" rows={data.categories} total={summary?.income_paisa}
        loading={data.categoriesLoading} error={data.categoriesError} onRetry={() => void retry(data.loadCategories)} />
      <OverviewCategories type="expense" rows={data.categories} total={summary?.expense_paisa}
        loading={data.categoriesLoading} error={data.categoriesError} onRetry={() => void retry(data.loadCategories)} />
    </div>}
  </div>;
}

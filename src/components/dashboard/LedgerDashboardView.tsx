import { useRef, useState } from "react";
import { Plus } from "lucide-react";
import { useApp } from "../../context/AppContext";
import { inventoryEnabled } from "../../config/inventory";
import { formatDisplayDate, getKarachiBusinessDate } from "../../lib/dates";
import { formatPaisa } from "../../lib/money";
import { WorkspacePageHeader } from "../layout/WorkspacePageHeader";
import { OverviewPeriodControls, type OverviewPeriod } from "./OverviewPeriodControls";
import { OverviewCashMovement, OverviewCashPosition, OverviewCategories, OverviewValue } from "./OverviewPanels";
import { OverviewTrend, overviewTrendRange, useDailyOverviewTrend } from "./OverviewTrend";
import { OverviewInventory } from "./OverviewInventory";
import { overviewRange, previousRange, useOverviewComparison } from "./useOverviewComparison";
import { useOverviewData } from "./useOverviewData";
import "./overview-workspace.css";

const metricLabels = [
  { key: "income_paisa", label: "Income", kind: "income" },
  { key: "expense_paisa", label: "Expenses", kind: "expense" },
  { key: "net_profit_paisa", label: "Net result", kind: "net" },
] as const;

const dateRange = (start: string, end: string) => start === end ? formatDisplayDate(start)
  : `${formatDisplayDate(start)} – ${formatDisplayDate(end)}`;

function comparisonAmount(amount: number | undefined, prior: number | undefined) {
  if (amount === undefined || prior === undefined || !Number.isSafeInteger(amount) || !Number.isSafeInteger(prior)) return null;
  const delta = Number(BigInt(amount) - BigInt(prior));
  return Number.isSafeInteger(delta) ? `${delta > 0 ? "+" : ""}${formatPaisa(delta)} vs prior` : null;
}

export function LedgerDashboardView() {
  const { startNewEntry, setCurrentView } = useApp();
  const today = getKarachiBusinessDate();
  const [period, setPeriod] = useState<OverviewPeriod>("day");
  const [date, setDate] = useState(today);
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [compare, setCompare] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const [fromDate, toDate] = overviewRange(period, date, start, end);
  const day = period === "day";
  const data = useOverviewData(day, fromDate, toDate);
  const rolling = useDailyOverviewTrend(day ? fromDate : null, data.comparisonVersion);
  const comparison = useOverviewComparison(compare, fromDate, toDate, data.comparisonVersion);
  const summary = data.loading || data.error ? null : data.summary;
  const partial = summary && "is_partial" in summary && summary.is_partial;
  const comparisonRange = compare && fromDate <= toDate ? previousRange(fromDate, toDate) : null;
  const range = dateRange(fromDate, toDate);
  const retry = async (read: () => Promise<unknown>) => {
    await read();
    if (document.activeElement === document.body) heading.current?.focus();
  };

  return <div className="sp-workspace-page overview-workspace">
    <WorkspacePageHeader view="dashboard" headingRef={heading}
      actions={<button type="button" className="button button-primary overview-mobile-entry" onClick={startNewEntry}><Plus size={16} />New entry</button>} />
    <OverviewCashPosition accounts={data.accounts} loading={data.accountsLoading} error={data.accountsError}
      onRetry={() => void retry(data.loadAccounts)} onOpen={() => setCurrentView("accounts")} />

    <section className="overview-activity" aria-labelledby="overview-period-heading">
      <div className="overview-activity-header">
        <div><h2 id="overview-period-heading">Cash Book activity</h2><p>{range}</p></div>
        <OverviewPeriodControls period={period} setPeriod={setPeriod} currentDate={date}
          setCurrentDate={value => { if (value.slice(0, 7) <= today.slice(0, 7)) setDate(value); }}
          rangeStart={start} setRangeStart={setStart} rangeEnd={end} setRangeEnd={setEnd}
          today={today} comparison={compare} onComparisonChange={setCompare} />
      </div>
      {data.error && <p className="overview-state" role="alert">Totals unavailable. <button className="overview-link" type="button" onClick={() => void retry(data.loadPeriod)}>Retry totals</button></p>}
      {partial && <p className="overview-state" role="status">Device totals · May include pending entries</p>}
      {comparisonRange && <p className="overview-state" role="status">{comparison.error
        ? <>{comparison.error} <button className="overview-link" type="button" onClick={() => void retry(comparison.retry)}>Retry comparison</button></>
        : comparison.totals ? `Prior period · ${dateRange(...comparisonRange)}` : "Loading comparison…"}</p>}
      <div className="overview-kpis" aria-busy={data.loading}>
        {metricLabels.map(({ key, label, kind }) => <div className="overview-kpi" data-kind={kind} key={key}>
          <span>{label}</span><OverviewValue amount={summary?.[key]} />
          {compare && !partial && <small>{comparisonAmount(summary?.[key], comparison.totals?.[key])}</small>}
        </div>)}
        <div className="overview-kpi"><span>Entries</span><strong className="overview-value">{summary?.transaction_count.toLocaleString() ?? "—"}</strong></div>
      </div>
    </section>

    <div className="overview-analysis">
      <OverviewTrend rows={day ? rolling.rows || [] : data.trend} loading={day ? !rolling.rows && !rolling.error : data.loading}
        unavailable={day ? Boolean(rolling.error) : Boolean(data.error)}
        range={day ? overviewTrendRange(rolling.rows || [], "Last 7 days") : range}
        onRetry={day ? rolling.retry : () => void retry(data.loadPeriod)} />
      <OverviewCashMovement totals={summary} />
    </div>
    {data.categoriesError ? <section className="overview-panel" aria-label="Category breakdown">
      <div className="overview-panel-head"><h2>Category breakdown</h2></div>
      <p className="overview-state" role="alert">Categories unavailable. <button type="button" className="overview-link" onClick={() => void retry(data.loadCategories)}>Retry categories</button></p>
    </section> : <div className="overview-breakdowns">
      {(["income", "expense"] as const).map(type => <OverviewCategories key={type} type={type}
        rows={data.categories} total={type === "income" ? summary?.income_paisa : summary?.expense_paisa}
        loading={data.categoriesLoading} error={data.categoriesError} onRetry={() => void retry(data.loadCategories)} />)}
    </div>}
    {inventoryEnabled && <OverviewInventory onOpen={() => setCurrentView("inventory")} />}
  </div>;
}

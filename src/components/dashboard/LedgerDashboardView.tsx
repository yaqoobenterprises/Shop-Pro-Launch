import { WorkspacePageHeader } from "../layout/WorkspacePageHeader";
import { useOverviewData } from "./useOverviewData";
import { inventoryEnabled } from "../../config/inventory";
import React, { useState, useRef, useMemo } from "react";
import { formatDisplayDate, getKarachiBusinessDate } from "../../lib/dates";
import { formatPaisa } from "../../lib/money";
import { OverviewIncomeSources } from "./OverviewIncomeSources";
import { OverviewMovement } from "./OverviewMovement";
import { OverviewPeriodControls, type OverviewPeriod } from "./OverviewPeriodControls";
import { OverviewMetricCard } from "./OverviewMetricCard";
import { OverviewBalanceCard } from "./OverviewBalanceCard";
import { OverviewAreaChart } from "./OverviewAreaChart";
import { type ReportTrendBucket } from "../../lib/reportAnalytics";
import { getWeekRangeForDate } from "../../lib/reportDateRanges";
import {
  TrendingUp,
  ArrowUpRight,
  ArrowDownLeft,
  Landmark,
  Banknote,
  WalletCards,
} from "lucide-react";

import { overviewRange, useOverviewComparison } from "./useOverviewComparison";
import { CategoryDonut } from "../charts/CategoryDonut";

export const LedgerDashboardView: React.FC = () => {
  const [compare, setCompare] = useState(false);
  const [period, setPeriod] = useState<OverviewPeriod>("day");
  const [currentDate, setCurrentDate] = useState(getKarachiBusinessDate());
  const [rangeStart, setRangeStart] = useState(getKarachiBusinessDate());
  const [rangeEnd, setRangeEnd] = useState(getKarachiBusinessDate());
  const heading = useRef<HTMLHeadingElement>(null);
  const [fromDate, toDate] = overviewRange(period, currentDate, rangeStart, rangeEnd);
  const data = useOverviewData(period === "day", fromDate, toDate);
  const { summary: activeSummary, trend: rangeTrend, categories: breakdowns,
    loading: isLoading, error: loadError, accounts, accountsLoading, accountsError,
    categoriesLoading, categoriesError } = data;
  const comparison = useOverviewComparison(compare, fromDate, toDate, data.comparisonVersion);
  const retry = async (load: () => Promise<unknown>) => {
    await load();
    if (document.activeElement === document.body) heading.current?.focus();
  };
  const dailyData = period === "day" ? activeSummary : null;
  const activeIncome = activeSummary?.income_paisa || 0;
  const activeExpense = activeSummary?.expense_paisa || 0;
  const activeProfit = activeSummary?.net_profit_paisa || 0;

  const activeAccounts = accounts.filter((account) => account.is_active);
  const positiveAccounts = activeAccounts.filter(account => account.balance_paisa > 0);
  const listedAccounts = positiveAccounts.length ? activeAccounts.filter(account => account.balance_paisa <= 0) : activeAccounts;
  const totalBalancePaisa = Number(activeAccounts.reduce(
    (sum, account) => sum + BigInt(account.balance_paisa), 0n,
  ));

  const expenseBreakdowns = useMemo(
    () => breakdowns.filter((b) => b.type === "expense" && b.total_paisa > 0),
    [breakdowns],
  );
  const expenseBreakdownTotal = expenseBreakdowns.reduce((sum, item) => sum + item.total_paisa, 0);
  const trendRows: ReportTrendBucket[] = period === "day" && dailyData ? [{ key: currentDate, label: formatDisplayDate(currentDate), title: formatDisplayDate(currentDate), income_paisa: activeIncome, expense_paisa: activeExpense, net_profit_paisa: activeProfit, transaction_count: dailyData.transaction_count }] : rangeTrend;
  const selectedRangeLabel = period === "day"
    ? formatDisplayDate(currentDate)
    : period === "week"
      ? getWeekRangeForDate(currentDate).map(formatDisplayDate).join(" – ")
      : period === "month"
        ? new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${currentDate.slice(0, 7)}-01T00:00:00.000Z`))
        : `${formatDisplayDate(rangeStart)} – ${formatDisplayDate(rangeEnd)}`;
  const periodState = isLoading ? "loading" : !activeSummary || loadError ? "unavailable" : "ready";
  return (
    <div className="sp-workspace-page overview-page aq-overview">
      <WorkspacePageHeader view="dashboard" headingRef={heading} description={selectedRangeLabel} actions={
        <OverviewPeriodControls
          period={period}
          setPeriod={setPeriod}
          currentDate={currentDate}
          setCurrentDate={setCurrentDate}
          rangeStart={rangeStart}
          setRangeStart={setRangeStart}
          rangeEnd={rangeEnd}
          setRangeEnd={setRangeEnd}
          comparison={compare} onComparisonChange={setCompare}
          today={getKarachiBusinessDate()}
        />
      } />

      {compare && <p className="sp-comparison-note" role="status">{comparison.error || (comparison.totals ? "Compared with the previous period of the same length" : "Loading comparison…")} {comparison.error && <button className="sp-chart-link" type="button" onClick={() => void retry(comparison.retry)}>Retry comparison</button>}</p>}
      {dailyData && "is_partial" in dailyData && dailyData.is_partial && <p role="status" className="sp-comparison-note">Device totals · Daily figures include pending entries on this device only.</p>}
      {loadError && (
        <div role="alert" className="aq-overview__error">
          <strong>Period totals unavailable</strong>
          <span>{loadError}</span>
          <button type="button" className="button button-secondary" onClick={() => void retry(data.loadPeriod)}>Retry totals</button>
        </div>
      )}

      <div className="cashbook-overview-summary" aria-label="Business overview">
        <OverviewBalanceCard amountPaisa={totalBalancePaisa} loading={accountsLoading}
          unavailable={Boolean(accountsError) || !activeAccounts.length} accountCount={activeAccounts.length} />
        <section className="sp-financial-summary" aria-label="Cash Book totals for the selected period">
          <h2 className="sp-financial-summary__heading">Cash Book totals</h2>
          <div className="sp-financial-grid">
            <OverviewMetricCard label="Income" icon={ArrowDownLeft} tone="positive"
              previous={comparison.totals?.income_paisa} trend={trendRows.map(r => r.income_paisa)} amountPaisa={activeIncome} state={periodState} />
            <OverviewMetricCard label="Expenses" icon={ArrowUpRight} tone="negative"
              previous={comparison.totals?.expense_paisa} trend={trendRows.map(r => r.expense_paisa)} amountPaisa={activeExpense} state={periodState} />
            <OverviewMetricCard label="Net result" scope="Income minus expenses" icon={TrendingUp}
              previous={comparison.totals?.net_profit_paisa} trend={trendRows.map(r => r.net_profit_paisa)} amountPaisa={activeProfit}
              tone={activeProfit < 0 ? "negative" : "default"} state={periodState} />
          </div>
        </section>
      </div>
      {inventoryEnabled && <p className="sp-comparison-note">Account balances include inventory receipts and payments.</p>}

      <div className="aq-overview__visuals">
        <section className={`panel cash-panel ${period === "day" ? "cash-panel--day" : ""} ${period === "day" && !isLoading && !loadError && dailyData && !activeIncome && !activeExpense ? "cash-panel--empty" : ""}`}>
          <div className="panel-heading">
            <div>
              <h2>Income & expenses</h2>
              <p className="overview-chart-range">{selectedRangeLabel}</p>
            </div>
          </div>
          {isLoading ? <div className="clarity-chart-empty" role="status">Loading income and expenses…</div>
            : loadError ? <div className="clarity-chart-empty">Chart unavailable.</div>
            : <OverviewAreaChart rows={trendRows} range={selectedRangeLabel} />}
          {period === "day" && <button className="sp-chart-link" type="button" onClick={() => setPeriod("week")}>Explore weekly trend</button>}

        </section>

        <section className={`panel aq-overview__distribution ${!categoriesLoading && !categoriesError && expenseBreakdowns.length === 0 ? "aq-overview__distribution--empty" : ""}`}>
          <div className="panel-heading">
            <div>
              <h2>Expenses by category</h2>
              <p className="overview-chart-range">{selectedRangeLabel}</p>
            </div>
          </div>
          {categoriesLoading ? <p className="aq-overview__empty" role="status">Loading categories…</p>
            : categoriesError ? <div role="alert" className="aq-overview__error"><strong>Categories unavailable</strong><span>{categoriesError}</span><button className="button button-secondary" type="button" onClick={() => void retry(data.loadCategories)}>Retry categories</button></div>
              : expenseBreakdowns.length === 0 ? (
                <p className="aq-overview__empty">No expenses for this period.</p>
              ) : (
                <>
                  <CategoryDonut compact items={expenseBreakdowns.map(b => ({ key: b.category_id || b.category_name, label: b.category_name, amountPaisa: b.total_paisa }))} />
                  {!isLoading && !loadError && activeSummary && activeExpense !== expenseBreakdownTotal && (
                    <p className="aq-overview__coverage">Category totals do not match the period expense total. Review the source entries.</p>
                  )}
                </>
              )}
        </section>
      </div>

      <div className="aq-overview__details">
        <OverviewIncomeSources breakdowns={breakdowns} loading={categoriesLoading} error={categoriesError}
          incomePaisa={!isLoading && !loadError && activeSummary ? activeIncome : undefined}
          range={selectedRangeLabel} onRetry={() => void retry(data.loadCategories)} />
        <section className="panel transactions-panel">
          <div className="panel-heading"><h2>Cash & bank accounts</h2><span className="aq-overview__basis">Current balances</span></div>
          {accountsLoading ? <p role="status" className="aq-overview__empty">Loading accounts…</p>
            : accountsError ? <div role="alert" className="aq-overview__error"><strong>Accounts unavailable</strong><span>{accountsError}</span><button className="button button-secondary" type="button" onClick={() => void retry(data.loadAccounts)}>Retry accounts</button></div>
              : activeAccounts.length === 0 ? <p className="aq-overview__empty">No active accounts.</p>
                : <>
                  {positiveAccounts.length > 0 && <CategoryDonut compact label="Positive balances" itemKind="account" listLabel="Current balances by account" items={positiveAccounts.map(account => ({ key: account.id, label: `${account.name} · ${account.type === "CASH" ? "Cash" : account.type === "BANK" ? "Bank" : "Wallet"}${account.is_default ? " · Primary" : ""}`, amountPaisa: account.balance_paisa }))} />}
                  {positiveAccounts.length > 0 && listedAccounts.length > 0 && <h3 className="overview-account-subheading">Zero & negative balances</h3>}
                  {listedAccounts.length > 0 && <ul aria-label={positiveAccounts.length ? "Zero and negative account balances" : "Current balances by account"} className="aq-overview__accounts">
                    {listedAccounts.map((acc) => (
                      <li className="transaction" key={acc.id}>
                        <span className="transaction-icon">{acc.type === "CASH" ? <Banknote size={18} aria-hidden="true" /> : acc.type === "BANK" ? <Landmark size={18} aria-hidden="true" /> : <WalletCards size={18} aria-hidden="true" />}</span>
                        <div><strong>{acc.name}</strong><small>{acc.type === "CASH" ? "Cash" : acc.type === "BANK" ? "Bank" : "Wallet"}{acc.is_default ? " · Primary" : ""}</small></div>
                        <strong className="num">{formatPaisa(acc.balance_paisa)}</strong>
                      </li>
                    ))}
                  </ul>}</>}
        </section>
      </div>
      <OverviewMovement totals={activeSummary} loading={isLoading} unavailable={Boolean(loadError)} range={selectedRangeLabel} />
    </div>
  );
};

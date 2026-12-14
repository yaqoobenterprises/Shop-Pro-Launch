import { readWorkspace, useWorkspaceReadCache } from "../../context/WorkspaceReadCache";
import { LoadingShape } from "../common/LoadingShape";
import { useDrilldown } from "../../context/DrilldownContext";
import { WorkspacePageHeader } from "../layout/WorkspacePageHeader";
import { ENTRY_TYPE_LABELS } from "../../lib/entryLabels";
import { loadPeriodAnalytics, type PeriodAnalytics } from "../../services/periodAnalyticsService";
import { useLedgerRefresh } from "../../hooks/useLedgerRefresh";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FileSpreadsheet,
} from "lucide-react";
import { ledgerService } from "../../services/ledgerService";
import { formatPaisa } from "../../lib/money";
import { formatDisplayDate, getKarachiBusinessDate } from "../../lib/dates";
import type { Category, Transaction } from "../../types/ledger";
import { buildReportCategoryBreakdown, buildReportTrend, calculateReportTotals, getTrendGrouping } from "../../lib/reportAnalytics";
import { exportReportsWorkbook } from "../../services/reportExportService";
import { ReportFiltersPanel, type ReportFilters } from "./ReportFiltersPanel";
import { CashFlowChart } from "../charts/CashFlowChart";
import { DataTable } from "../tables/DataTable";
import { transactionColumns } from "../tables/transactionColumns";
import { exportToCSV } from "../../lib/utils";
import { ReportExpenseChart } from "./ReportExpenseChart";
import { ReportSummary } from "./ReportSummary";
import { AnimatedAmount } from "../common/AnimatedAmount";
import "./reports-workspace.css";

export const LedgerReportsView: React.FC = () => {
  const today = getKarachiBusinessDate();
  const drilldown = useDrilldown()?.request;
  const initial = drilldown?.view === "reports" ? drilldown : null;
  const currentMonthStart = `${today.slice(0, 7)}-01`;
  const [filters, setFilters] = useState<ReportFilters>({
    fromDate: initial?.fromDate || currentMonthStart,
    toDate: initial?.toDate || today,
    type: initial?.type || "all",
    categoryId: "all",
  });
  const cache = useWorkspaceReadCache();
  const reportKey = `report:${JSON.stringify([filters.fromDate, filters.toDate, filters.type, filters.categoryId])}`;
  const [analytics, setAnalytics] = useState<PeriodAnalytics | null>(() => cache?.get<PeriodAnalytics>(reportKey) || null);
  const [analyticsKey, setAnalyticsKey] = useState(reportKey);
  const [showRecords, setShowRecords] = useState(false);
  const [recordsLoaded, setRecordsLoaded] = useState(false);
  const [loadingRecords, setLoadingRecords] = useState(false);
  const [registerError, setRegisterError] = useState<string | undefined>();
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const columns = useMemo(() => transactionColumns(), []);
  const requestId = useRef(0);
  const activeReportKey = useRef(reportKey);
  const showRecordsRef = useRef(showRecords);
  showRecordsRef.current = showRecords;

  useEffect(() => {
    let cancelled = false;
    void ledgerService.getCategories().then((items) => {
      if (!cancelled) setCategories(items.filter((item) => item.is_active));
    }).catch((error: unknown) => {
      console.warn("Could not load report categories:", error);
    });
    return () => { cancelled = true; };
  }, []);

  const loadReport = useCallback(async () => {
    const id = ++requestId.current;
    setIsLoading(true);
    setLoadError(null); setLoadingRecords(false);
    const keepRegister = activeReportKey.current === reportKey && showRecordsRef.current;
    activeReportKey.current = reportKey;
    if (!keepRegister) { setShowRecords(false); setTransactions([]); setRecordsLoaded(false); }
    const cached = cache?.get<PeriodAnalytics>(reportKey);
    if (cached) { setAnalytics(cached); setAnalyticsKey(reportKey); }
    try {
      const report = await readWorkspace(cache, reportKey, () => loadPeriodAnalytics({
        startDate: filters.fromDate,
        endDate: filters.toDate,
        type: filters.type,
        categoryId: filters.categoryId,
      }));
      if (id !== requestId.current) return;
      setAnalytics(report); setAnalyticsKey(reportKey);
      setRegisterError(undefined);
      if (report.records) { setTransactions(report.records); setRecordsLoaded(true); }
      else if (keepRegister) {
        setRecordsLoaded(false); setLoadingRecords(true);
        try {
          const rows = await ledgerService.getAllFilteredTransactions({ startDate: filters.fromDate, endDate: filters.toDate, type: filters.type, categoryId: filters.categoryId, status: "active" });
          if (id === requestId.current) { setTransactions(rows); setRecordsLoaded(true); }
        } catch (error) {
          if (id === requestId.current) { setTransactions([]); setRegisterError(error instanceof Error ? error.message : "Entries could not load."); }
        } finally { if (id === requestId.current) setLoadingRecords(false); }
      } else { setTransactions([]); setRecordsLoaded(false); }

    } catch (error) {
      if (id !== requestId.current) return;
      setTransactions([]); setAnalytics(null); setAnalyticsKey(reportKey); setRecordsLoaded(false); setShowRecords(false);
      setLoadError(error instanceof Error ? error.message : "The selected report could not be loaded.");
    } finally {
      if (id === requestId.current) setIsLoading(false);
    }
  }, [filters, cache, reportKey]);

  useEffect(() => { void loadReport(); }, [loadReport]);

  useLedgerRefresh(loadReport);

  const currentAnalytics = analyticsKey === reportKey ? analytics : null;
  const initialLoading = analyticsKey !== reportKey || (isLoading && !currentAnalytics);
  const totals = useMemo(() => currentAnalytics?.totals || calculateReportTotals(transactions), [currentAnalytics, transactions]);
  const trend = useMemo(
    () => currentAnalytics?.trend || buildReportTrend(transactions, filters.fromDate, filters.toDate),
    [currentAnalytics, transactions, filters.fromDate, filters.toDate],
  );
  const categoryBreakdown = useMemo(
    () => currentAnalytics?.categories || buildReportCategoryBreakdown(transactions),
    [currentAnalytics, transactions],
  );
  const grouping = getTrendGrouping(filters.fromDate, filters.toDate);

  const expenseCategories = useMemo(
    () => categoryBreakdown.filter((item) => item.type === "expense" && item.total_paisa > 0),
    [categoryBreakdown],
  );
  const getRecords = () => ledgerService.getAllFilteredTransactions({ startDate: filters.fromDate, endDate: filters.toDate, type: filters.type, categoryId: filters.categoryId, status: "active" });
  const loadRegisterRecords = async () => {
    if (loadingRecords) return;
    const id = requestId.current; setLoadingRecords(true); setRegisterError(undefined);
    try { const rows = await getRecords(); if (id === requestId.current) { setTransactions(rows); setRecordsLoaded(true); } }
    catch (error) { if (id === requestId.current) setRegisterError(error instanceof Error ? error.message : "Entries could not load."); }
    finally { if (id === requestId.current) setLoadingRecords(false); }
  };

  const openRegister = () => {
    setShowRecords(value => !value);
    if (!showRecords && !recordsLoaded) void loadRegisterRecords();
  };

  const handleExport = async () => {
    if (isLoading || analyticsKey !== reportKey || loadError) return;
    setIsExporting(true); setExportError(null);
    try {
      const records = recordsLoaded ? transactions : await getRecords();
      const exported = calculateReportTotals(records);
      if (exported.income_paisa !== totals.income_paisa || exported.expense_paisa !== totals.expense_paisa || exported.transaction_count !== totals.transaction_count || exported.net_profit_paisa !== totals.net_profit_paisa) throw new Error("Report changed during export. Refresh the report and try again.");
      await exportReportsWorkbook({
        transactions: records,
        categories,
        fromDate: filters.fromDate,
        toDate: filters.toDate,
        type: filters.type,
        categoryId: filters.categoryId,
        trend,
        grouping,
      });
    } catch (error) {
      setExportError(error instanceof Error ? error.message : "Could not create the Excel workbook.");
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="sp-workspace-page reports-page reports-modern">
      <WorkspacePageHeader view="reports" actions={
        <button type="button" className="button button-secondary" onClick={handleExport} disabled={isExporting || isLoading || analyticsKey !== reportKey || Boolean(loadError)}>
          <FileSpreadsheet size={17} aria-hidden="true" />
          {isExporting ? "Preparing Excel…" : "Export Excel"}
        </button>
      } />

      {exportError && <p role="alert" className="reports-modern__error">{exportError}</p>}
      <ReportFiltersPanel
        filters={filters}
        categories={categories}
        today={today}
        isLoading={isLoading}
        onApply={setFilters}
      />

      {loadError && <div role="alert" className="reports-modern__error reports-modern__load-error">{loadError} <button type="button" onClick={() => { void loadReport(); }}>Retry</button></div>}

      {isLoading && !initialLoading && <span className="sr-only" role="status">Updating previously loaded report.</span>}
      <ReportSummary totals={totals} loading={initialLoading} unavailable={Boolean(loadError)} />

      <div className="report-visual-grid">
      <section className="reports-modern__chart-panel report-trend-card">
        <div className="reports-modern__section-heading">
          <div><h2>Cash Book income &amp; expenses</h2></div>
          <div className="reports-modern__legend"><span><i className="is-income" />Income</span><span><i className="is-expense" />Expenses</span></div>
        </div>
        {initialLoading ? <LoadingShape kind="chart" label="Loading chart…" /> : loadError ? <p>Chart unavailable.</p> : <CashFlowChart minimal rows={trend} range={`${formatDisplayDate(filters.fromDate)} – ${formatDisplayDate(filters.toDate)}`} />}

      </section>

      {initialLoading || loadError ? <section className="reports-modern__table-panel report-expense-card"><div className="reports-modern__section-heading"><h2>Expenses by category</h2></div>{initialLoading ? <LoadingShape kind="donut" label="Loading expenses…" /> : <div className="clarity-chart-empty" role="status">Expense distribution unavailable.</div>}</section> : <ReportExpenseChart categories={expenseCategories} />}
      </div>

      <div className="reports-modern__analysis-grid">
        {(["income", "expense", "other"] as const).map(group => {
          const items = categoryBreakdown.filter(item => group === "other" ? item.type !== "income" && item.type !== "expense" : item.type === group);
          if (group === "other" && items.length === 0) return null;
          return <section key={group} className="reports-modern__table-panel report-category-card">
          <div className="reports-modern__section-heading"><div><h2>{group === "income" ? "Income categories" : group === "expense" ? "Expense categories" : "Other categories"}</h2></div></div>
          {initialLoading ? <LoadingShape kind="categories" label="Loading categories…" /> : loadError ? <div className="reports-modern__empty">Categories unavailable.</div> : items.length === 0 ? <div className="reports-modern__empty">No entries in this period.</div> : <div className="reports-modern__table-scroll"><table className="report-category-table"><thead><tr><th>Category</th><th>Type</th><th>Entries</th><th>Total</th></tr></thead><tbody>
            {[...items].sort((a,b) => b.total_paisa - a.total_paisa || a.category_name.localeCompare(b.category_name)).map((item) => <tr key={item.key}><td><strong>{item.category_name}</strong><small className="report-category-type">{ENTRY_TYPE_LABELS[item.type]}</small></td><td><span className={`reports-modern__type-badge type-${item.type}`}>{ENTRY_TYPE_LABELS[item.type]}</span></td><td>{item.entry_count}</td><td className={item.type === "expense" ? "amount-expense" : item.type === "income" ? "amount-income" : ""}>{formatPaisa(item.total_paisa)}</td></tr>)}
          </tbody></table></div>}
        </section>;
        })}
      </div>

        <details className="reports-modern__table-panel report-movement-card">
          <summary className="report-movement-summary">Other cash movements</summary>
          <div className="reports-modern__movement-list">
            <div><span>Capital added</span><strong><AnimatedAmount amountPaisa={totals.capital_in_paisa} loading={initialLoading} error={Boolean(loadError)} /></strong></div>
            <div><span>Owner withdrawals</span><strong><AnimatedAmount amountPaisa={totals.withdrawal_paisa} loading={initialLoading} error={Boolean(loadError)} /></strong></div>
            <div><span>Balance increases</span><strong><AnimatedAmount amountPaisa={totals.adjustment_in_paisa} loading={initialLoading} error={Boolean(loadError)} /></strong></div>
            <div><span>Balance decreases</span><strong><AnimatedAmount amountPaisa={totals.adjustment_out_paisa} loading={initialLoading} error={Boolean(loadError)} /></strong></div>
          </div>
        </details>

      <section className="reports-modern__table-panel reports-modern__transactions" data-expanded={showRecords}>
        <div className="reports-modern__section-heading"><div><h2>Report entries</h2><p>{initialLoading ? "Loading entries…" : loadError ? "Entry count unavailable" : `${totals.transaction_count.toLocaleString()} matching entries`}</p></div><button className="button button-secondary" type="button" aria-expanded={showRecords} disabled={isLoading || Boolean(loadError)} onClick={() => { void openRegister(); }}>{showRecords ? "Hide entries" : "View entries"}</button></div>
        {showRecords && analyticsKey === reportKey && <>
        <DataTable data={transactions} columns={columns} label="Report entries" loading={initialLoading || (loadingRecords && !transactions.length)} error={registerError || loadError || undefined} onRetry={() => { void loadRegisterRecords(); }} searchable getRowId={tx => tx.id}
          onExportSelected={rows => exportToCSV("shop_pro_selected_entries", ["Date", "Type", "Category", "Description", "Account", "Amount"], rows.map(tx => [tx.business_date, tx.type, tx.category_name || "", tx.raw_text, tx.account_name || "", (tx.amount_paisa / 100).toFixed(2)]), today)} />
        </>}
      </section>
    </div>
  );
};

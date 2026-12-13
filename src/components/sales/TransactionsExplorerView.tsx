import { WorkspacePageHeader } from "../layout/WorkspacePageHeader";
import { useLedgerRefresh } from "../../hooks/useLedgerRefresh";
import { useSubmissionGuard } from "../../hooks/useSubmissionGuard";
import { minorUnitsToDecimal } from "../../lib/decimalMoney";
import { entryStatusLabel } from "../../lib/receiptPresentation";
import { ENTRY_TYPE_LABELS } from "../../lib/entryLabels";
import React, { useCallback, useState, useEffect, useMemo, useRef } from "react";
import { useAuth } from "../../context/AuthContext";
import { hasPermission } from "../../lib/permissions";
import { Select } from "../common/Select";
import { ledgerService } from "../../services/ledgerService";
import { SupabaseSessionRequiredError } from "../../lib/supabase";
import { Transaction, Category } from "../../types/ledger";
import { DataTable } from "../tables/DataTable";
import { transactionColumns } from "../tables/transactionColumns";
import { TransactionMobileRow } from "../tables/TransactionMobileRow";
import { DatePicker } from "../common/DatePicker";
import { useRegion } from "../../regional/region";
import { useI18n } from "../../i18n";
import { formatDisplayDate, getKarachiBusinessDate } from "../../lib/dates";
import { exportToCSV as downloadCSV } from "../../lib/utils";
import {
  Download,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import { VoidModal } from "../chat/VoidModal";
import { TransactionDetailModal } from "../common/TransactionDetailModal";

export const TransactionsExplorerView: React.FC = () => {
  const { user } = useAuth();
  const canManage = hasPermission(user?.role, "VOID_EXPENSE");
  const { region } = useRegion();
  const { t } = useI18n();
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [selectedType, setSelectedType] = useState("all");
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [selectedStatus, setSelectedStatus] = useState<"active" | "voided" | "all">("all");
  const [filtersExpanded, setFiltersExpanded] = useState(false);
  const activeFilterCount = [startDate, endDate, selectedType !== "all", selectedCategory !== "all", selectedStatus !== "all"].filter(Boolean).length;

  const [categories, setCategories] = useState<Category[]>([]);
  const [categoryError, setCategoryError] = useState("");
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [categoryAttempt, setCategoryAttempt] = useState(0);
  const categoryFeedback = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const requestedCategoryRetry = useRef(false);
  const [page, setPage] = useState(0);
  const pageSize = 25;
  const requestId = useRef(0);
  const { busy: isExporting, run: runExport } = useSubmissionGuard();
  const [exportError, setExportError] = useState("");
  const [exportFeedback, setExportFeedback] = useState("");
  const [recordFeedback, setRecordFeedback] = useState("");
  const entryReturnFocus = useRef<HTMLElement | null>(null);
  const entriesHeading = useRef<HTMLHeadingElement>(null);
  const [voidingTx, setVoidingTx] = useState<Transaction | null>(null);
  const [selectedDetailTx, setSelectedDetailTx] = useState<Transaction | null>(null);
  const viewEntry = useCallback((transaction: Transaction) => {
    entryReturnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSelectedDetailTx(transaction);
  }, []);
  const voidEntry = useCallback((transaction: Transaction) => {
    entryReturnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setVoidingTx(transaction);
  }, []);

  const getCurrentFilter = useCallback(() => ({
    searchQuery: searchQuery.trim() || undefined,
    startDate: startDate || undefined,
    endDate: endDate || undefined,
    type: selectedType,
    categoryId: selectedCategory,
    status: selectedStatus,
  }), [searchQuery, startDate, endDate, selectedType, selectedCategory, selectedStatus]);

  useEffect(() => {
    let active = true;
    setCategoriesLoading(true);
    setCategoryError("");
    void ledgerService.getCategories().then(items => { if (active) setCategories(items); })
      .catch(() => { if (active) setCategoryError("Category filters could not load. Your entries are still available."); })
      .finally(() => { if (active) setCategoriesLoading(false); });
    return () => { active = false; };
  }, [categoryAttempt]);

  useEffect(() => {
    if (categoriesLoading || !requestedCategoryRetry.current) return;
    requestedCategoryRetry.current = false;
    if (document.activeElement === document.body) (categoryError ? categoryFeedback.current : searchInput.current)?.focus();
  }, [categoriesLoading, categoryError]);

  useEffect(() => () => { requestId.current++; }, []);

  const loadData = useCallback(async (requestedPage = page) => {
    const request = ++requestId.current;
    setIsLoading(true);
    setLoadError("");
    try {
      const res = await ledgerService.getFilteredTransactions({
        ...getCurrentFilter(),
        limit: pageSize,
        offset: requestedPage * pageSize,
      });

      if (request !== requestId.current) return;
      const lastPage = Math.max(0, Math.ceil(res.count / pageSize) - 1);
      if (requestedPage > lastPage) { setPage(lastPage); return; }
      setTransactions(res.transactions);
      setTotalCount(res.count);
    } catch (err) {
      if (request !== requestId.current) return;
      console.error("Error fetching transactions:", err);
      setTransactions([]);
      setTotalCount(0);
      setLoadError(
        err instanceof SupabaseSessionRequiredError
          ? err.message
          : "Entries could not load. Retry to keep your search and filters.",
      );
    } finally {
      if (request === requestId.current) setIsLoading(false);
    }
  }, [page, getCurrentFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (page !== 0) setPage(0);
    else void loadData(0);
  };

  const handleExportCSV = () => runExport(async () => {
    setExportError("");
    setExportFeedback("");
    const headers = [
      "ID",
      "Business Date",
      "Device Time",
      "Type",
      "Category",
      t("currency.amountLabel", { currency: region.currency }),
      "Raw Text",
      "Status",
      "Void Reason",
      "Created By",
      "Account ID",
      "Account",
      "Adjustment Direction",
    ];
    try {
      const exportedTransactions = await ledgerService.getAllFilteredTransactions(
        getCurrentFilter(),
      );
      if (exportedTransactions.length === 0) {
        setExportFeedback("No matching entries were found for this export. Refresh the list and try again.");
        return;
      }
      const rows = exportedTransactions.map((tx) => [
        tx.id,
        tx.business_date,
        tx.device_entry_time,
        tx.type,
        tx.category_name || "",
        minorUnitsToDecimal(tx.amount_paisa),
        tx.raw_text,
        tx.local_posting ? entryStatusLabel(tx) : tx.status,
        tx.void_reason || "",
        tx.created_by_name || "",
        tx.account_id || "",
        tx.account_name || "",
        tx.adjustment_dir || "",
      ]);
      downloadCSV(
        "shop_pro_ledger_export",
        headers,
        rows,
        getKarachiBusinessDate(),
      );
      setExportFeedback(`CSV download requested for ${exportedTransactions.length.toLocaleString()} ${exportedTransactions.length === 1 ? 'entry' : 'entries'}.`);
    } catch (err) {
      console.error("Error exporting transactions:", err);
      setExportError("The CSV export could not be completed. Please retry.");
    }
  });

  const resetFilters = () => {
    setSearchQuery("");
    setSelectedType("all");
    setSelectedCategory("all");
    setSelectedStatus("all");
    setStartDate("");
    setEndDate("");
    setPage(0);
  };
  const filterLabels = [
    startDate && `From ${formatDisplayDate(startDate)}`,
    endDate && `Through ${formatDisplayDate(endDate)}`,
    selectedType !== "all" && ENTRY_TYPE_LABELS[selectedType as keyof typeof ENTRY_TYPE_LABELS],
    selectedCategory !== "all" && (categories.find(category => category.id === selectedCategory)?.name || "Category unavailable"),
    selectedStatus !== "all" && (selectedStatus === "active" ? "Active" : "Voided"),
  ].filter(Boolean);

  useLedgerRefresh(loadData);

  const columns = useMemo(() => transactionColumns(viewEntry, canManage ? voidEntry : undefined, t("transactions.account")), [t, canManage, viewEntry, voidEntry]);

  return (
    <div className="sp-workspace-page entries-page">
      <WorkspacePageHeader view="sales" headingRef={entriesHeading} actions={
          <button
            type="button"
            className="button button-secondary"
            onClick={handleExportCSV}
            disabled={isExporting || isLoading || Boolean(loadError) || totalCount === 0}
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            {isExporting ? "Preparing CSV…" : "Export CSV"}
          </button>
      } />

      {exportError && (
        <div role="alert" className="toast-note" style={{ background: "var(--danger-bg)", borderColor: "var(--danger)", color: "var(--danger)" }}>
          {exportError}
        </div>
      )}

      {exportFeedback && <p role="status" className="toast-note">{exportFeedback}</p>}
      {recordFeedback && <p role="status" className="toast-note">{recordFeedback}</p>}
      {categoryError && (
        <div ref={categoryFeedback} tabIndex={-1} role="alert" className="toast-note entries-filter-error">
          <span>{categoryError}</span><button type="button" className="button button-secondary" onClick={() => { requestedCategoryRetry.current = true; setCategoryAttempt(value => value + 1); }}>Retry categories</button>
        </div>
      )}

      <div className="panel sp-entry-register">
        <DataTable data={transactions} columns={columns} label="Entries" loading={isLoading} error={loadError} onRetry={() => void loadData()} getRowId={tx => tx.id}
          toolbar={<div className="sp-entry-toolbar">
        <form onSubmit={handleSearchSubmit} className="sp-register-search">
          <Search className="h-4 w-4" aria-hidden="true" />
          <input
            ref={searchInput}
            value={searchQuery}
            onChange={(e) => { setSearchQuery(e.target.value); setPage(0); }}
            placeholder="Search description or note…"
            aria-label="Search entries"
          />
        </form>
        <button type="button" className="entries-filter-toggle button button-ghost" aria-expanded={filtersExpanded} aria-controls="entries-filter-options" onClick={() => setFiltersExpanded(value => !value)}><SlidersHorizontal size={17} aria-hidden="true" /><span>Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}</span></button>
          </div>}
          filterDetails={<>
            {activeFilterCount > 0 && <div className="sp-active-filters" aria-label="Active filters">
              {filterLabels.map((label, index) => <span key={index}>{label}</span>)}
              <button type="button" className="sp-chart-link" onClick={resetFilters}>Reset filters</button>
            </div>}
        <div id="entries-filter-options" className="sp-entry-filters" hidden={!filtersExpanded}>
        <DatePicker value={startDate} onChange={v => { setStartDate(v); setPage(0); }} ariaLabel="Entries start date" placeholder="From date" max={endDate || undefined} />
        <DatePicker value={endDate} onChange={v => { setEndDate(v); setPage(0); }} ariaLabel="Entries end date" placeholder="To date" min={startDate || undefined} />
        <Select
          value={selectedType}
          onChange={(e) => {
            setSelectedType(e.target.value);
            setPage(0);
          }}
          aria-label="Filter by type"
        >
          <option value="all">All Types</option>
          <option value="income">Income</option>
          <option value="expense">Expenses</option>
          <option value="capital_in">{ENTRY_TYPE_LABELS.capital_in}</option>
          <option value="withdrawal">{ENTRY_TYPE_LABELS.withdrawal}</option>
          <option value="adjustment">{ENTRY_TYPE_LABELS.adjustment}</option>
        </Select>

        <Select
          value={selectedCategory}
          disabled={categoriesLoading}
          onChange={(e) => {
            setSelectedCategory(e.target.value);
            setPage(0);
          }}
          aria-label="Filter by category"
        >
          <option value="all">{categoriesLoading ? 'Loading categories…' : 'All categories'}</option>
          {selectedCategory !== 'all' && !categories.some(category => category.id === selectedCategory) && <option value={selectedCategory}>Selected category unavailable</option>}
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.kind})
            </option>
          ))}
        </Select>

        <Select
          value={selectedStatus}
          onChange={(e) => {
            setSelectedStatus(e.target.value as "active" | "voided" | "all");
            setPage(0);
          }}
          aria-label="Filter by status"
        >
          <option value="all">All Status</option>
          <option value="active">Active Only</option>
          <option value="voided">Voided Only</option>
        </Select>

        </div>
        </>}
        renderMobileRow={tx => <TransactionMobileRow transaction={tx} onView={viewEntry} />}
        server={{ total: totalCount, pagination: { pageIndex: page, pageSize }, onChange: updater => setPage(current => (typeof updater === "function" ? updater({ pageIndex: current, pageSize }) : updater).pageIndex) }} />
      </div>

      {/* Real modals preserved */}
      {voidingTx && (
        <VoidModal
          transaction={voidingTx}
          returnFocusRef={entryReturnFocus}
          onConfirmVoid={async (id, reason, currentUpdatedAt) => {
            await ledgerService.voidTransaction(id, reason, currentUpdatedAt);
            entryReturnFocus.current = entriesHeading.current;
            setRecordFeedback('Entry voided. It remains in history.');
            setVoidingTx(null);
            void loadData();
          }}
          onClose={() => setVoidingTx(null)}
        />
      )}

      <TransactionDetailModal
        transaction={selectedDetailTx}
        isOpen={Boolean(selectedDetailTx)}
        onClose={() => setSelectedDetailTx(null)}
        canManage={canManage}
        onVoid={(tx) => {
          setSelectedDetailTx(null);
          setVoidingTx(tx);
        }}
      />
    </div>
  );
};

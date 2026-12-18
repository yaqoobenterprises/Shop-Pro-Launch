import { getSecurityPrincipal } from "../../lib/security";
import { isDemoOrganization } from "../../services/ledgerReadPolicy";
import { postedAccountChange } from "../../lib/receiptPresentation";
import { readWorkspace, useWorkspaceReadCache } from "../../context/WorkspaceReadCache";
import { useDrilldown } from "../../context/DrilldownContext";
import { WorkspacePageHeader } from "../layout/WorkspacePageHeader";
import { useLedgerRefresh } from "../../hooks/useLedgerRefresh";
import { useSubmissionGuard } from "../../hooks/useSubmissionGuard";
import { minorUnitsToDecimal } from "../../lib/decimalMoney";
import { ENTRY_TYPE_LABELS } from "../../lib/entryLabels";
import React, { useCallback, useState, useEffect, useRef } from "react";
import { useAuth } from "../../context/AuthContext";
import { isFeatureEnabled } from "../../config/features";
import { hasPermission } from "../../lib/permissions";
import { Select } from "../common/Select";
import { ledgerService } from "../../services/ledgerService";
import { SupabaseSessionRequiredError } from "../../lib/supabase";
import { Transaction, Category, LedgerAccount } from "../../types/ledger";
import { TransactionFilters } from "./TransactionFilters";
import { TransactionRegister } from "./TransactionRegister";
import "./transactions-workspace.css";
import { DatePicker } from "../common/DatePicker";
import { useRegion } from "../../regional/region";
import { useI18n } from "../../i18n";
import { getKarachiBusinessDate } from "../../lib/dates";
import { exportToCSV as downloadCSV } from "../../lib/utils";
import {
  Download,
  Search,
} from "lucide-react";
import { VoidModal } from "../chat/VoidModal";
import { TransactionDetailModal } from "../common/TransactionDetailModal";

export const TransactionsExplorerView: React.FC<{ onOpenCustomer?: (customerId:string)=>void }> = ({ onOpenCustomer }) => {
  const { user } = useAuth();
  const cache = useWorkspaceReadCache();
  const drilldown = useDrilldown()?.request;
  const initial = drilldown?.view === "sales" ? drilldown : null;
  const canManage = hasPermission(user?.role, "VOID_EXPENSE");
  const { region } = useRegion();
  const { t } = useI18n();
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [startDate, setStartDate] = useState(initial?.fromDate || "");
  const [endDate, setEndDate] = useState(initial?.toDate || "");
  const [selectedType, setSelectedType] = useState<string>(initial?.type || "all");
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [selectedStatus, setSelectedStatus] = useState<"active" | "voided" | "all">("all");
  const [filtersExpanded, setFiltersExpanded] = useState(Boolean(initial));
  const [selectedAccount, setSelectedAccount] = useState(initial?.accountId || "all");
  const [accounts, setAccounts] = useState<LedgerAccount[]>([]);
  const [accountsError, setAccountsError] = useState(false);
  const [debouncedSearch, setDebouncedSearch] = useState("");
  useEffect(() => { const timer = window.setTimeout(() => setDebouncedSearch(searchQuery), 220); return () => window.clearTimeout(timer); }, [searchQuery]);
  useEffect(() => { if (!filtersExpanded) return; let live = true; void Promise.resolve().then(() => ledgerService.getPaymentAccounts({ includeInactive: true })).then(items => { if (live) { setAccounts(items); setAccountsError(false); } }).catch(() => { if (live) setAccountsError(true); }); return () => { live = false; }; }, [filtersExpanded]);
  const activeFilterCount = [startDate, endDate, selectedType !== "all", selectedCategory !== "all", selectedStatus !== "all", selectedAccount !== "all"].filter(Boolean).length;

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

  const getCurrentFilter = useCallback(() => ({
    searchQuery: debouncedSearch.trim() || undefined,
    ...(selectedAccount !== "all" ? { accountId: selectedAccount } : {}),
    startDate: startDate || undefined,
    endDate: endDate || undefined,
    type: selectedType,
    categoryId: selectedCategory,
    status: selectedStatus,
  }), [debouncedSearch, startDate, endDate, selectedType, selectedCategory, selectedStatus, selectedAccount]);

  const filterKey = JSON.stringify([getCurrentFilter(), page]);
  const [seed] = useState(() => cache?.get<{ transactions: Transaction[]; count: number }>(`transactions:${filterKey}`));
  const [transactions, setTransactions] = useState<Transaction[]>(() => seed?.transactions || []);
  const [resultKey, setResultKey] = useState(() => seed ? filterKey : "");
  const [pendingOnly, setPendingOnly] = useState(false);
  const [totalCount, setTotalCount] = useState(() => seed?.count || 0);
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
    const key = JSON.stringify([getCurrentFilter(), requestedPage]);
    setIsLoading(true);
    try {
      const res = await readWorkspace(cache, `transactions:${key}`, () => ledgerService.getFilteredTransactions({
        ...getCurrentFilter(),
        limit: pageSize,
        offset: requestedPage * pageSize,
      }));

      if (request !== requestId.current) return;
      const lastPage = Math.max(0, Math.ceil(res.count / pageSize) - 1);
      if (requestedPage > lastPage) { setPage(lastPage); return; }
      setTransactions(res.transactions); setResultKey(key);
      setLoadError("");
      setPendingOnly(res.source === "pending");
      setTotalCount(res.count);
    } catch (err) {
      if (request !== requestId.current) return;
      console.error("Error fetching transactions:", err);
      setTransactions([]);
      setTotalCount(0);
      setLoadError(
        err instanceof SupabaseSessionRequiredError
          ? err.message
          : "Transactions could not load. Retry to keep your search and filters.",
      );
    } finally {
      if (request === requestId.current) setIsLoading(false);
    }
  }, [page, getCurrentFilter, cache]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery !== debouncedSearch) { setDebouncedSearch(searchQuery); setPage(0); }
    else if (page !== 0) setPage(0);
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
      "Posted Account Change (Paisa)",
    ];
    try {
      const exportedTransactions = await ledgerService.getAllFilteredTransactions(
        getCurrentFilter(),
        isDemoOrganization(getSecurityPrincipal()?.organizationId) ? {} : { requireCloudSource: true },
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
        tx.status,
        tx.void_reason || "",
        tx.created_by_name || "",
        tx.account_id || "",
        tx.account_name || "",
        tx.adjustment_dir || "",
        postedAccountChange(tx) ?? "",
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

  useLedgerRefresh(loadData);

  return (
    <div className="sp-workspace-page transactions-page" data-filters-open={filtersExpanded}>
      <WorkspacePageHeader view="sales" headingRef={entriesHeading} actions={
          <button
            type="button"
            className="button button-secondary transactions-export"
            aria-label={isExporting ? "Preparing CSV…" : "Export CSV"}
            onClick={handleExportCSV}
            disabled={pendingOnly || transactions.some(row => row.posting_state) || isExporting || isLoading || resultKey !== filterKey || Boolean(loadError) || searchQuery !== debouncedSearch || totalCount === 0}
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span className="transaction-export-full" aria-hidden="true">{isExporting ? "Preparing CSV…" : "Export CSV"}</span><span className="transaction-export-short" aria-hidden="true">{isExporting ? "Preparing…" : "Export"}</span>
          </button>
      } />

      {pendingOnly && <p role="status" className="toast-note">Cloud history is unavailable. This list shows work pending on this device.</p>}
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

      <TransactionRegister transactions={transactions} total={totalCount} page={page} pageSize={pageSize}
        loading={!loadError && resultKey !== filterKey} error={loadError} onView={viewEntry} onRetry={() => void loadData()}
        onPageChange={setPage} toolbar={<>
        <form onSubmit={handleSearchSubmit} className="transactions-search">
          <Search className="h-4 w-4" aria-hidden="true" />
          <input
            ref={searchInput}
            value={searchQuery}
            onChange={(e) => { setSearchQuery(e.target.value); setPage(0); }}
            placeholder="Search transactions"
            aria-label="Search transactions"
          />
        </form>
        <TransactionFilters open={filtersExpanded} onOpenChange={setFiltersExpanded} count={activeFilterCount}>
        <DatePicker value={startDate} onChange={v => { setStartDate(v); setPage(0); }} ariaLabel="Transactions start date" placeholder="From date" max={endDate || undefined} />
        <DatePicker value={endDate} onChange={v => { setEndDate(v); setPage(0); }} ariaLabel="Transactions end date" placeholder="To date" min={startDate || undefined} />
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
          <option value="customer_receipt">Customer payments / advances</option>
          <option value="supplier_payment">Payable payments / advances</option>
          <option value="loan_lent">Cash lent</option>
          <option value="loan_borrowed">Cash borrowed</option>
          {isFeatureEnabled("accounting") && <option value="asset_purchase">Asset purchases</option>}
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

        <Select aria-label="Filter by account" value={selectedAccount} onChange={event => { setSelectedAccount(event.target.value); setPage(0); }}>
          <option value="all">All accounts</option>
          {selectedAccount !== "all" && !accounts.some(item => item.id === selectedAccount) && <option value={selectedAccount}>Selected account</option>}
          {accounts.map(item => <option key={item.id} value={item.id}>{item.name}{item.is_active ? "" : " (inactive)"}</option>)}
        </Select>
        {accountsError && <small role="status">Account list unavailable. Reopen filters to retry.</small>}
        <button
          type="button"
          onClick={() => {
            setSelectedAccount("all");
            setSearchQuery("");
            setSelectedType("all");
            setSelectedCategory("all");
            setSelectedStatus("all");
            setStartDate("");
            setEndDate("");
            setPage(0);
          }}
          className="button button-ghost transactions-reset"
        >
          Reset
        </button>
        </TransactionFilters>
      </>} />

      {isLoading && resultKey === filterKey && <span className="sr-only" role="status">Updating previously loaded transactions.</span>}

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
        onOpenCustomer={onOpenCustomer}
        canManage={canManage && String(selectedDetailTx?.type) !== "investment"}
        onVoid={(tx) => {
          setSelectedDetailTx(null);
          setVoidingTx(tx);
        }}
      />
    </div>
  );
};

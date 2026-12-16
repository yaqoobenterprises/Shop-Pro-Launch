import { readWorkspace, useWorkspaceReadCache } from "../../context/WorkspaceReadCache";
import { useCallback, useEffect, useRef, useState } from "react";
import { ledgerService } from "../../services/ledgerService";
import { loadPeriodAnalytics } from "../../services/periodAnalyticsService";
import { useLedgerRefresh } from "../../hooks/useLedgerRefresh";
import type { CategoryBreakdown, DailySummary, LedgerAccount } from "../../types/ledger";
import type { ReportTrendBucket, calculateReportTotals } from "../../lib/reportAnalytics";
import { isDemoSessionActive } from "../../services/demoModeService";

type Summary = DailySummary | ReturnType<typeof calculateReportTotals>;
interface PeriodState {
  key: string;
  summary: Summary | null;
  trend: ReportTrendBucket[];
  categories: CategoryBreakdown[];
  loading: boolean;
  categoriesLoading: boolean;
  error: string | null;
  categoriesError: string | null;
  trendError: string | null;
}
const emptyPeriod = (key: string): PeriodState => ({
  key, summary: null, trend: [], categories: [], loading: true,
  categoriesLoading: true, error: null, categoriesError: null, trendError: null,
});
const message = (error: unknown) => error instanceof Error ? error.message : "Please try again.";
function verifySummary(summary: Summary) {
  const values = Object.entries(summary).filter(([key]) => key.endsWith("_paisa") || key === "transaction_count");
  if (values.some(([, amount]) => !Number.isSafeInteger(amount))) {
    throw new Error("Period totals exceed supported precision.");
  }
  return summary;
}

/** Independent sources stay usable when a supporting read fails. Never mix date ranges. */
export function useOverviewData(day: boolean, start: string, end: string, includeAccounts = true) {
  const cache = useWorkspaceReadCache();
  const key = `${day}:${start}:${end}`;
  const cacheKey = `overview:${key}`;
  const [period, setPeriod] = useState<PeriodState>(() => cache?.get<PeriodState>(cacheKey) || emptyPeriod(key));
  const [accounts, setAccounts] = useState<LedgerAccount[]>(() => cache?.get<LedgerAccount[]>("overview:accounts") || []);
  const [accountsLoading, setAccountsLoading] = useState(includeAccounts);
  const [accountsReady, setAccountsReady] = useState(() => cache?.get<LedgerAccount[]>("overview:accounts") !== undefined);
  const [accountsError, setAccountsError] = useState<string | null>(null);
  const [comparisonVersion, setComparisonVersion] = useState(0);
  const accountRequest = useRef(0), periodRequest = useRef(0), categoryRequest = useRef(0);

  const loadAccounts = useCallback(async () => {
    const request = ++accountRequest.current;
    setAccountsLoading(true);
    try {
      const result = await readWorkspace(cache, "overview:accounts", async () => {
      const result = await ledgerService.getPaymentAccounts({ requireCloudSource: !isDemoSessionActive() });
      // A total outside the supported integer range must never be rounded for display.
      let total = 0n;
      for (const account of result.filter(item => item.is_active)) {
        if (!Number.isSafeInteger(account.balance_paisa)) throw new Error("Account balances could not be verified.");
        total += BigInt(account.balance_paisa);
      }
      if (total > BigInt(Number.MAX_SAFE_INTEGER) || total < BigInt(Number.MIN_SAFE_INTEGER)) {
        throw new Error("The combined balance exceeds the supported amount range. Review individual accounts.");
      }
      return result;
      });
      if (request === accountRequest.current) { setAccounts(result); setAccountsReady(true); setAccountsError(null); }
    } catch (error) {
      if (request === accountRequest.current) { setAccountsError(message(error)); setAccounts([]); setAccountsReady(false); }
    } finally {
      if (request === accountRequest.current) setAccountsLoading(false);
    }
  }, [cache]);

  const loadCategories = useCallback(async () => {
    const request = ++categoryRequest.current;
    setPeriod(state => ({ ...state, categoriesLoading: true }));
    try {
      const categories = await ledgerService.getCategoryBreakdown(start);
      if (request === categoryRequest.current) setPeriod(state => ({ ...state, categories, categoriesError: null, categoriesLoading: false }));
    } catch (error) {
      if (request === categoryRequest.current) setPeriod(state => ({ ...state, categoriesError: message(error), categoriesLoading: false }));
    }
  }, [start]);

  const loadPeriod = useCallback(async () => {
    const request = ++periodRequest.current;
    ++categoryRequest.current;
    setPeriod(state => state.key === key ? { ...state, loading: true, categoriesLoading: true } : emptyPeriod(key));
    setComparisonVersion(version => version + 1);
    if (start > end) {
      setPeriod({ ...emptyPeriod(key), loading: false, categoriesLoading: false,
        error: "The start date must be on or before the end date.", categoriesError: "Choose a valid date range." });
      return;
    }
    if (day) {
      await Promise.all([
        ledgerService.getDailySummary(start).then(summary => {
          verifySummary(summary);
          if (summary.is_partial) throw new Error("Posted daily totals are unavailable. Reconnect to refresh.");
          if (request === periodRequest.current) setPeriod(state => ({ ...state, summary, error: null, loading: false }));
        }).catch(error => {
          if (request === periodRequest.current) setPeriod(state => ({ ...state, summary: null, error: message(error), loading: false }));
        }),
        loadCategories(),
      ]);
      return;
    }
    try {
      const snapshot = await readWorkspace(cache, cacheKey, async () => {
      const result = await loadPeriodAnalytics({ startDate: start, endDate: end });
      verifySummary(result.totals);
      const { totals, trend, categories } = result;
      if (![totals.income_paisa, totals.expense_paisa, totals.net_profit_paisa, totals.transaction_count].every(Number.isSafeInteger)
        || BigInt(totals.income_paisa) - BigInt(totals.expense_paisa) !== BigInt(totals.net_profit_paisa)) {
        throw new Error("Period totals could not be reconciled.");
      }
      const sameSum = (values: number[], expected: number) =>
        Number.isSafeInteger(expected) && values.every(Number.isSafeInteger)
        && values.reduce((sum, value) => sum + BigInt(value), 0n) === BigInt(expected);
      const trendValid = sameSum(trend.map(row => row.income_paisa), totals.income_paisa)
        && sameSum(trend.map(row => row.expense_paisa), totals.expense_paisa)
        && sameSum(trend.map(row => row.net_profit_paisa), totals.net_profit_paisa);
      const categoriesValid = categories.every(row => Number.isSafeInteger(row.total_paisa) && row.total_paisa >= 0)
        && sameSum(categories.filter(row => row.type === "income").map(row => row.total_paisa), totals.income_paisa)
        && sameSum(categories.filter(row => row.type === "expense").map(row => row.total_paisa), totals.expense_paisa);
      return { ...emptyPeriod(key), loading: false, categoriesLoading: false,
        summary: totals, trend: trendValid ? trend : [], trendError: trendValid ? null : "Trend totals could not be reconciled.",
        categoriesError: categoriesValid ? null : "Category totals could not be reconciled.", categories: categoriesValid ? categories.map(item => ({
          business_date: start, type: item.type, category_id: item.category_id || "uncategorized",
          category_name: item.category_id ? item.category_name : "Uncategorized", total_paisa: item.total_paisa, entry_count: item.entry_count,
        })) : [] };
      });
      if (request === periodRequest.current) setPeriod(snapshot);
    } catch (error) {
      if (request === periodRequest.current) setPeriod({ ...emptyPeriod(key), loading: false,
        categoriesLoading: false, error: message(error), categoriesError: message(error) });
    }
  }, [key, start, end, day, loadCategories, cache, cacheKey]);

  const invalidatePeriod = useCallback(() => { ++periodRequest.current; ++categoryRequest.current; }, []);
  useEffect(() => { if (includeAccounts) void loadAccounts(); }, [loadAccounts, includeAccounts]);
  useEffect(() => {
    void loadPeriod();
    return invalidatePeriod;
  }, [loadPeriod, invalidatePeriod]);
  useEffect(() => () => { ++accountRequest.current; }, []);
  const refresh = useCallback(async () => { await Promise.all([includeAccounts ? loadAccounts() : Promise.resolve(), loadPeriod()]); }, [includeAccounts, loadAccounts, loadPeriod]);
  useLedgerRefresh(refresh);

  const visiblePeriod = period.key === key ? period : emptyPeriod(key);
  return { ...visiblePeriod, loading: visiblePeriod.loading && !visiblePeriod.summary && !visiblePeriod.error, categoriesLoading: visiblePeriod.categoriesLoading && !visiblePeriod.categories.length && !visiblePeriod.categoriesError, refreshing: visiblePeriod.loading && Boolean(visiblePeriod.summary), accounts, accountsLoading: accountsLoading && !accountsReady && !accountsError, accountsRefreshing: accountsLoading && accountsReady, accountsError,
    comparisonVersion, loadAccounts, loadPeriod, loadCategories: day ? loadCategories : loadPeriod };
}

import { readWorkspace, useWorkspaceReadCache } from "../../context/WorkspaceReadCache";
import { useCallback, useEffect, useRef, useState } from "react";
import { ledgerService } from "../../services/ledgerService";
import { getKarachiBusinessDate } from "../../lib/dates";
import type { LedgerAccount, Transaction, TransactionDraft } from "../../types/ledger";
import type { SeedCategory } from "../../parser";

interface Day {
  date: string;
  transactions: Transaction[];
  drafts: TransactionDraft[];
}
const emptyDay = (date: string): Day => ({ date, transactions: [], drafts: [] });
const message = (error: unknown) => error instanceof Error && error.message.trim() ? error.message : "Check your connection and try again.";

export function useCashbookDay(selectedDate = getKarachiBusinessDate(), activityDate = selectedDate) {
  const cache = useWorkspaceReadCache();
  const entriesKey = `cashbook:posted:${activityDate}`;
  const [day, setDay] = useState<Day>(() => ({ ...emptyDay(selectedDate), transactions: cache?.get<Transaction[]>(entriesKey) || [] }));
  const activityRef = useRef(activityDate);
  const [loadedActivity, setLoadedActivity] = useState(activityDate);
  const [loading, setLoading] = useState(true);
  const [dayLoadError, setDayLoadError] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<LedgerAccount[]>(() => cache?.get<LedgerAccount[]>("cashbook:accounts") || []);
  const [parserCategories, setParserCategories] = useState<SeedCategory[]>(() => cache?.get<SeedCategory[]>("cashbook:categories") || []);
  const [metadataLoading, setMetadataLoading] = useState(true);
  const [metadataError, setMetadataError] = useState<string | null>(null);
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const dayRequest = useRef(0), metadataRequest = useRef(0);

  const loadEntries = useCallback(async () => {
    const request = ++dayRequest.current;
    setLoading(true);
    setDayLoadError(null);
    const sameActivity = activityRef.current === activityDate;
    activityRef.current = activityDate;
    setDay(current => ({ date: selectedDate, transactions: sameActivity ? current.transactions : cache?.get<Transaction[]>(entriesKey) || [], drafts: current.date === selectedDate && sameActivity ? current.drafts : [] }));
    setLoadedActivity(activityDate);
    // Each refresh is tied to both the selected entry date and current activity day.
    try {
      const [transactions, drafts, selectedDrafts] = await Promise.allSettled([
        readWorkspace(cache, entriesKey, () => ledgerService.getTransactionsForDate(activityDate)), ledgerService.getTransactionDrafts(activityDate),
        selectedDate !== activityDate ? ledgerService.getTransactionDrafts(selectedDate) : Promise.resolve(undefined),
      ]);
      if (request !== dayRequest.current) return;
      const failure = [transactions, drafts, selectedDrafts].find(result => result.status === "rejected");
      if (failure?.status === "rejected") setDayLoadError(message(failure.reason));
      setDay(current => {
        const available = drafts.status === "fulfilled" ? drafts.value : current.drafts;
        const older = selectedDrafts.status === "fulfilled" ? selectedDrafts.value ?? [] : [];
        return { date: selectedDate, transactions: transactions.status === "fulfilled" ? transactions.value : current.transactions,
          drafts: [...new Map([...available, ...older].map(draft => [draft.id, draft])).values()] };
      });
    } catch (error) {
      if (request === dayRequest.current) setDayLoadError(message(error));
    } finally {
      if (request === dayRequest.current) setLoading(false);
    }
  }, [selectedDate, activityDate, cache, entriesKey]);

  const loadMetadata = useCallback(async () => {
    const request = ++metadataRequest.current;
    setMetadataLoading(true);
    setMetadataError(null);
    setCategoryError(null);
    const [availableAccounts, categories] = await Promise.allSettled([
      readWorkspace(cache, "cashbook:accounts", () => ledgerService.getPaymentAccounts()), readWorkspace(cache, "cashbook:categories", () => ledgerService.getParserCategories()),
    ]);
    if (request !== metadataRequest.current) return;
    setAccounts(availableAccounts.status === "fulfilled" ? availableAccounts.value : []);
    setMetadataError(availableAccounts.status === "rejected" ? message(availableAccounts.reason) : null);
    setParserCategories(categories.status === "fulfilled" ? categories.value : []);
    setCategoryError(categories.status === "rejected" ? message(categories.reason) : null);
    setMetadataLoading(false);
  }, [cache]);

  const loadDayData = useCallback(async () => {
    await Promise.all([loadEntries(), loadMetadata()]);
  }, [loadEntries, loadMetadata]);
  const invalidateEntries = useCallback(() => { ++dayRequest.current; }, []);
  const invalidateMetadata = useCallback(() => { ++metadataRequest.current; }, []);
  useEffect(() => {
    void loadEntries();
    return invalidateEntries;
  }, [loadEntries, invalidateEntries]);
  useEffect(() => {
    void loadMetadata();
    return invalidateMetadata;
  }, [loadMetadata, invalidateMetadata]);
  // Cash Book reads on entry, date changes and explicit user actions only.
  // Posting/undo and manual recovery call the loaders directly. Do not attach
  // foreground, reconnect, realtime or sync-triggered background refreshes.

  const current = day.date === selectedDate && loadedActivity === activityDate;
  return { ...(current ? day : emptyDay(selectedDate)), loading: loading || !current,
    dayLoadError: current ? dayLoadError : null, accounts, parserCategories, metadataLoading, metadataError, categoryError,
    loadDayData, loadEntries, loadMetadata };
}

import { useCallback, useEffect, useRef, useState } from "react";
import { ledgerService } from "../../services/ledgerService";
import { getKarachiBusinessDate } from "../../lib/dates";
import { useLedgerRefresh } from "../../hooks/useLedgerRefresh";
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
  const [day, setDay] = useState<Day>(() => emptyDay(selectedDate));
  const [loading, setLoading] = useState(true);
  const [dayLoadError, setDayLoadError] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<LedgerAccount[]>([]);
  const [parserCategories, setParserCategories] = useState<SeedCategory[]>([]);
  const [metadataLoading, setMetadataLoading] = useState(true);
  const [metadataError, setMetadataError] = useState<string | null>(null);
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const dayRequest = useRef(0), metadataRequest = useRef(0);

  const loadEntries = useCallback(async () => {
    const request = ++dayRequest.current;
    setLoading(true);
    setDayLoadError(null);
    setDay(current => current.date === selectedDate ? current : emptyDay(selectedDate));
    // Each refresh is tied to both the selected entry date and current activity day.
    try {
      const [transactions, drafts, selectedDrafts] = await Promise.all([
        ledgerService.getTransactionsForDate(activityDate), ledgerService.getTransactionDrafts(activityDate),
        selectedDate !== activityDate ? ledgerService.getTransactionDrafts(selectedDate) : Promise.resolve(undefined),
      ]);
      if (request === dayRequest.current) setDay({ date: selectedDate, transactions, drafts: selectedDrafts ? [...drafts, ...selectedDrafts.filter(draft => !drafts.some(item => item.id === draft.id))] : drafts });
    } catch (error) {
      if (request === dayRequest.current) setDayLoadError(message(error));
    } finally {
      if (request === dayRequest.current) setLoading(false);
    }
  }, [selectedDate, activityDate]);

  const loadMetadata = useCallback(async () => {
    const request = ++metadataRequest.current;
    setMetadataLoading(true);
    setMetadataError(null);
    setCategoryError(null);
    const [availableAccounts, categories] = await Promise.allSettled([
      ledgerService.getPaymentAccounts(), ledgerService.getParserCategories(),
    ]);
    if (request !== metadataRequest.current) return;
    setAccounts(availableAccounts.status === "fulfilled" ? availableAccounts.value : []);
    setMetadataError(availableAccounts.status === "rejected" ? message(availableAccounts.reason) : null);
    setParserCategories(categories.status === "fulfilled" ? categories.value : []);
    setCategoryError(categories.status === "rejected" ? message(categories.reason) : null);
    setMetadataLoading(false);
  }, []);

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
  useLedgerRefresh(loadDayData);

  const current = day.date === selectedDate;
  return { ...(current ? day : emptyDay(selectedDate)), loading: loading || !current,
    dayLoadError: current ? dayLoadError : null, accounts, parserCategories, metadataLoading, metadataError, categoryError,
    loadDayData, loadEntries, loadMetadata };
}

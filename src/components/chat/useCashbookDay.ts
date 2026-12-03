import { useCallback, useEffect, useRef, useState } from "react";
import { ledgerService } from "../../services/ledgerService";
import { getKarachiBusinessDate } from "../../lib/dates";
import { useLedgerRefresh } from "../../hooks/useLedgerRefresh";
import type { DailySummary, LedgerAccount, Transaction, TransactionDraft } from "../../types/ledger";
import type { SeedCategory } from "../../parser";

interface Day { date: string; transactions: Transaction[]; drafts: TransactionDraft[]; summary: DailySummary | null }
const emptyDay = (date: string): Day => ({ date, transactions: [], drafts: [], summary: null });
const message = (error: unknown) => error instanceof Error && error.message.trim() ? error.message : "Check your connection and try again.";

/** Commit daily read results together; supporting entry choices cannot hide valid activity. */
export function useCashbookDay() {
  const [day, setDay] = useState<Day>(() => emptyDay(getKarachiBusinessDate()));
  const [loading, setLoading] = useState(true);
  const [dayLoadError, setDayLoadError] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<LedgerAccount[]>([]);
  const [parserCategories, setParserCategories] = useState<SeedCategory[]>([]);
  const [suggestedCategories, setSuggestedCategories] = useState<SeedCategory[]>([]);
  const [metadataLoading, setMetadataLoading] = useState(true);
  const [metadataError, setMetadataError] = useState<string | null>(null);
  const dayRequest = useRef(0), metadataRequest = useRef(0);

  const loadEntries = useCallback(async () => {
    const request = ++dayRequest.current, date = getKarachiBusinessDate();
    setLoading(true);
    setDayLoadError(null);
    setDay(current => current.date === date ? current : emptyDay(date));
    try {
      const [transactions, summary, drafts] = await Promise.all([
        ledgerService.getTransactionsForDate(date), ledgerService.getDailySummary(date),
        ledgerService.getTransactionDrafts(date),
      ]);
      if (request === dayRequest.current) setDay({ date, transactions, summary, drafts });
    } catch (error) {
      if (request === dayRequest.current) setDayLoadError(message(error));
    } finally {
      if (request === dayRequest.current) setLoading(false);
    }
  }, []);

  const loadMetadata = useCallback(async () => {
    const request = ++metadataRequest.current;
    setMetadataLoading(true);
    setMetadataError(null);
    try {
      const [availableAccounts, categories] = await Promise.all([
        ledgerService.getPaymentAccounts(), ledgerService.getParserCategories(),
      ]);
      if (request !== metadataRequest.current) return;
      setAccounts(availableAccounts);
      setParserCategories(categories);
      setSuggestedCategories(categories);
      try {
        const suggestions = await ledgerService.getSuggestedParserCategories(categories);
        if (request === metadataRequest.current) setSuggestedCategories(suggestions);
      } catch {
        if (request === metadataRequest.current) setMetadataError("Recent suggestions could not be loaded. Categories and accounts are ready.");
      }
    } catch (error) {
      if (request === metadataRequest.current) setMetadataError(message(error));
    } finally {
      if (request === metadataRequest.current) setMetadataLoading(false);
    }
  }, []);

  const loadDayData = useCallback(async () => { await Promise.all([loadEntries(), loadMetadata()]); }, [loadEntries, loadMetadata]);
  const invalidate = useCallback(() => { ++dayRequest.current; ++metadataRequest.current; }, []);
  useEffect(() => { void loadDayData(); return invalidate; }, [loadDayData, invalidate]);
  useLedgerRefresh(loadDayData);

  return { ...day, loading, dayLoadError, accounts, parserCategories, suggestedCategories,
    metadataLoading, metadataError, loadDayData, loadEntries, loadMetadata, setParserCategories, setSuggestedCategories };
}

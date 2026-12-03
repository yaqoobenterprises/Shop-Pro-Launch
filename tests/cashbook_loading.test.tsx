import React from 'react';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCashbookDay } from '../src/components/chat/useCashbookDay';
import { TodayStrip } from '../src/components/chat/TodayStrip';
import { ChatFeed } from '../src/components/chat/ChatFeed';
import { ledgerService } from '../src/services/ledgerService';
import * as dates from '../src/lib/dates';
import type { DailySummary, LedgerAccount, Transaction } from '../src/types/ledger';
import { SEED_CATEGORIES } from '../src/parser';

vi.mock('../src/components/common/TransactionDetailModal', () => ({ TransactionDetailModal: () => null }));
vi.mock('../src/services/ledgerService', () => ({
  OFFLINE_SYNC_COMPLETE_EVENT: 'offline-sync-complete', ledgerService: {
    getTransactionsForDate: vi.fn(), getDailySummary: vi.fn(), getTransactionDrafts: vi.fn(),
    getPaymentAccounts: vi.fn(), getParserCategories: vi.fn(), getSuggestedParserCategories: vi.fn(),
    subscribeToLiveTransactions: vi.fn(() => () => {}),
  },
}));
const summary: DailySummary = { business_date: '2026-12-03', income_paisa: 30091, expense_paisa: 2091,
  net_profit_paisa: 28000, capital_in_paisa: 0, withdrawal_paisa: 0, adjustment_in_paisa: 0,
  adjustment_out_paisa: 0, transaction_count: 1 };
const transaction = { id: 'sample', amount_paisa: 30091, type: 'income', raw_text: 'Printing order',
  status: 'active', business_date: '2026-12-03', device_entry_time: '2026-12-03T10:00:00Z' } as Transaction;
const account = { id: 'cash', name: 'Till', type: 'CASH', is_active: true, balance_paisa: 30091 } as LedgerAccount;
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }
function View() {
  const data = useCashbookDay();
  return <><TodayStrip summary={data.summary} loading={data.loading} unavailable={Boolean(data.dayLoadError)} />
    {data.dayLoadError && <p role="alert">{data.dayLoadError}</p>}
    <button onClick={() => void data.loadEntries()}>Retry activity</button>
    <ChatFeed {...data} unavailable={Boolean(data.dayLoadError)} canManageTransactions={false}
      onEdit={vi.fn()} onVoid={vi.fn()} onRestore={vi.fn()} onAssignDraft={vi.fn()} /></>;
}
beforeEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.spyOn(dates, 'getKarachiBusinessDate').mockReturnValue('2026-12-03');
  vi.mocked(ledgerService.getTransactionsForDate).mockResolvedValue([transaction]);
  vi.mocked(ledgerService.getDailySummary).mockResolvedValue(summary);
  vi.mocked(ledgerService.getTransactionDrafts).mockResolvedValue([]);
  vi.mocked(ledgerService.getPaymentAccounts).mockResolvedValue([account]);
  vi.mocked(ledgerService.getParserCategories).mockResolvedValue(SEED_CATEGORIES);
  vi.mocked(ledgerService.getSuggestedParserCategories).mockResolvedValue(SEED_CATEGORIES);
});

describe('Cashbook daily loading and recovery', () => {
  it('shows genuine zero totals and empty activity after a successful empty read', async () => {
    vi.mocked(ledgerService.getTransactionsForDate).mockResolvedValue([]);
    vi.mocked(ledgerService.getDailySummary).mockResolvedValue({ ...summary,
      income_paisa: 0, expense_paisa: 0, net_profit_paisa: 0, transaction_count: 0 });
    render(<View />);
    await screen.findByText('No entries today');
    expect(screen.getAllByText('Rs 0')).toHaveLength(3);
  });
  it('does not claim zero amounts, counts or empty activity while the first read is pending', async () => {
    const pending = deferred<DailySummary>();
    vi.mocked(ledgerService.getDailySummary).mockReturnValue(pending.promise);
    render(<View />);
    expect(screen.getByText('Loading entries…')).toBeTruthy();
    expect(screen.getByText('Loading today’s activity…')).toBeTruthy();
    expect(screen.queryByText('No entries today')).toBeNull();
    expect(screen.queryByText('Rs 0')).toBeNull();
    expect(screen.queryByText('0 entries')).toBeNull();
    await act(async () => pending.resolve(summary));
    await screen.findByText('Rs 280');
  });

  it('keeps daily activity usable while supporting account reads are blocked', async () => {
    const pending = deferred<LedgerAccount[]>();
    vi.mocked(ledgerService.getPaymentAccounts).mockReturnValue(pending.promise);
    const { result } = renderHook(() => useCashbookDay());
    await waitFor(() => expect(result.current.summary).toBe(summary));
    expect(result.current.loading).toBe(false);
    expect(result.current.metadataLoading).toBe(true);
    await act(async () => pending.resolve([account]));
  });

  it('retries supporting choices without replacing a valid daily snapshot', async () => {
    vi.mocked(ledgerService.getParserCategories).mockRejectedValueOnce(new Error('Categories unavailable.'));
    const { result } = renderHook(() => useCashbookDay());
    await waitFor(() => expect(result.current.metadataError).toBe('Categories unavailable.'));
    expect(result.current.summary).toBe(summary);
    await act(async () => { await result.current.loadMetadata(); });
    expect(result.current.metadataError).toBeNull();
    expect(result.current.accounts).toEqual([account]);
    expect(ledgerService.getDailySummary).toHaveBeenCalledTimes(1);
  });

  it('retains base categories/accounts when recent suggestions fail', async () => {
    vi.mocked(ledgerService.getSuggestedParserCategories).mockRejectedValue(new Error('No recent history.'));
    const { result } = renderHook(() => useCashbookDay());
    await waitFor(() => expect(result.current.metadataLoading).toBe(false));
    expect(result.current.metadataError).toMatch(/Categories and accounts are ready/);
    expect(result.current.suggestedCategories).toBe(SEED_CATEGORIES);
    expect(result.current.accounts).toEqual([account]);
    expect(result.current.dayLoadError).toBeNull();
  });

  it('keeps failed first reads distinct from an empty cashbook and recovers them', async () => {
    vi.mocked(ledgerService.getDailySummary).mockRejectedValueOnce(new Error('Daily figures could not be verified.'));
    render(<View />);
    await screen.findByRole('alert');
    expect(screen.queryByText('No entries today')).toBeNull();
    expect(screen.queryByText('Rs 0')).toBeNull();
    expect(screen.getByText('Activity unavailable. Retry the daily read.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry activity' }));
    await screen.findByText('Rs 280');
    expect(ledgerService.getPaymentAccounts).toHaveBeenCalledTimes(1);
  });

  it('labels previously loaded activity after refresh failure without presenting stale totals as current', async () => {
    render(<View />);
    await screen.findByText('Rs 280');
    vi.mocked(ledgerService.getDailySummary).mockRejectedValueOnce(new Error('Connection lost.'));
    fireEvent.click(screen.getByRole('button', { name: 'Retry activity' }));
    await screen.findByRole('alert');
    expect(screen.getByText(/Previously loaded entries/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Open receipt for Printing order/ })).toBeTruthy();
    expect(screen.queryByText('Rs 280')).toBeNull();
  });

  it('discards late daily results instead of replacing the latest retry', async () => {
    const old = deferred<DailySummary>();
    vi.mocked(ledgerService.getDailySummary).mockReturnValueOnce(old.promise);
    const { result } = renderHook(() => useCashbookDay());
    await act(async () => { await result.current.loadEntries(); });
    await act(async () => old.resolve({ ...summary, income_paisa: 99 }));
    expect(result.current.summary).toBe(summary);
  });

  it('clears the previous business day when the new day read is pending', async () => {
    const { result } = renderHook(() => useCashbookDay());
    await waitFor(() => expect(result.current.summary).toBe(summary));
    const next = deferred<DailySummary>();
    vi.mocked(dates.getKarachiBusinessDate).mockReturnValue('2026-12-04');
    vi.mocked(ledgerService.getDailySummary).mockReturnValueOnce(next.promise);
    let read!: Promise<void>;
    act(() => { read = result.current.loadEntries(); });
    expect(result.current.summary).toBeNull();
    expect(result.current.transactions).toEqual([]);
    await act(async () => { next.resolve({ ...summary, business_date: '2026-12-04' }); await read; });
    expect(result.current.date).toBe('2026-12-04');
  });
});

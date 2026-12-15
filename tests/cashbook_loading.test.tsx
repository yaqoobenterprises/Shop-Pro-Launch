import React from 'react';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCashbookDay } from '../src/components/chat/useCashbookDay';
import { CashbookRegister } from '../src/components/chat/CashbookRegister';
import { ledgerService } from '../src/services/ledgerService';
import type { LedgerAccount, Transaction } from '../src/types/ledger';
import { SEED_CATEGORIES } from '../src/parser';

vi.mock('../src/services/ledgerService', () => ({
  OFFLINE_SYNC_COMPLETE_EVENT: 'offline-sync-complete', ledgerService: {
    getTransactionsForDate: vi.fn(), getTransactionDrafts: vi.fn(),
    getPaymentAccounts: vi.fn(), getParserCategories: vi.fn(),
    subscribeToLiveTransactions: vi.fn(() => () => {}),
  },
}));

const transaction = { id: 'sample', amount_paisa: 30091, type: 'income', note: 'Printing order',
  status: 'active', business_date: '2026-12-03' } as Transaction;
const account = { id: 'cash', name: 'Till', type: 'CASH', is_active: true, balance_paisa: 30091 } as LedgerAccount;
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
function View() {
  const data = useCashbookDay('2026-12-03');
  return <CashbookRegister transactions={data.transactions} drafts={data.drafts} accounts={data.accounts}
    loading={data.loading} error={data.dayLoadError} busy={false} onPost={vi.fn()}
    onRetry={() => void data.loadEntries()} onEntries={vi.fn()} />;
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(ledgerService.subscribeToLiveTransactions).mockReturnValue(() => {});
  vi.mocked(ledgerService.getTransactionsForDate).mockResolvedValue([transaction]);
  vi.mocked(ledgerService.getTransactionDrafts).mockResolvedValue([]);
  vi.mocked(ledgerService.getPaymentAccounts).mockResolvedValue([account]);
  vi.mocked(ledgerService.getParserCategories).mockResolvedValue(SEED_CATEGORIES);
});

describe('Cashbook activity recovery', () => {
  it('distinguishes loading from a successful empty result', async () => {
    const pending = deferred<Transaction[]>();
    vi.mocked(ledgerService.getTransactionsForDate).mockReturnValue(pending.promise);
    render(<View />);
    expect(screen.getByText('Loading entries…')).toBeTruthy();
    expect(screen.queryByText('No entries on this date.')).toBeNull();
    await act(async () => pending.resolve([]));
    expect(screen.getByText('No entries on this date.')).toBeTruthy();
  });

  it('keeps activity usable even if accounts or categories fail', async () => {
    vi.mocked(ledgerService.getParserCategories).mockRejectedValueOnce(new Error('Categories unavailable.'));
    const { result } = renderHook(() => useCashbookDay('2026-12-03'));
    await waitFor(() => expect(result.current.categoryError).toBe('Categories unavailable.'));
    expect(result.current.transactions).toEqual([transaction]);
    expect(result.current.accounts).toEqual([account]);
    await act(async () => { await result.current.loadMetadata(); });
    expect(result.current.categoryError).toBeNull();
    expect(result.current.parserCategories).toBe(SEED_CATEGORIES);
    expect(ledgerService.getTransactionsForDate).toHaveBeenCalledTimes(1);
  });

  it('labels a failed read, then retries and shows the actual activity', async () => {
    vi.mocked(ledgerService.getTransactionsForDate).mockRejectedValueOnce(new Error('Connection lost.'));
    render(<View />);
    await screen.findByRole('alert');
    expect(screen.getByText('Activity could not load.')).toBeTruthy();
    expect(screen.queryByText('No entries on this date.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh activity' }));
    await screen.findByText('Printing order');
    expect(ledgerService.getPaymentAccounts).toHaveBeenCalledTimes(1);
  });

  it('does not refresh Quick Entry on foreground, reconnect, local changes or sync events', async () => {
    const { result } = renderHook(() => useCashbookDay('2026-12-03'));
    await waitFor(() => expect(result.current.loading || result.current.metadataLoading).toBe(false));
    await act(async () => {
      for (const event of ['online', 'shop-pro:cloud-session-ready', 'offline-sync-complete', 'shop-pro:local-ledger-change']) {
        window.dispatchEvent(new Event(event));
      }
      document.dispatchEvent(new Event('visibilitychange'));
      await new Promise(resolve => setTimeout(resolve, 200));
    });
    expect(ledgerService.subscribeToLiveTransactions).not.toHaveBeenCalled();
    expect(ledgerService.getTransactionsForDate).toHaveBeenCalledTimes(1);
    expect(ledgerService.getPaymentAccounts).toHaveBeenCalledTimes(1);
    expect(result.current.dayLoadError).toBeNull();
    await act(async () => { await result.current.loadDayData(); });
    expect(ledgerService.getTransactionsForDate).toHaveBeenCalledTimes(2);
    expect(ledgerService.getPaymentAccounts).toHaveBeenCalledTimes(2);
  });

  it('retains loaded records on explicit refresh failure without the warning banner', async () => {
    render(<View />);
    await screen.findByText('Printing order');
    vi.mocked(ledgerService.getTransactionsForDate).mockRejectedValueOnce(new Error('Connection lost.'));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh activity' }));
    expect(await screen.findByText('Not updated')).toBeInTheDocument();
    expect(screen.queryByText('Showing last loaded entries.')).toBeNull();
    expect(screen.queryByText('Retry activity')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('Printing order')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh activity' }));
    await waitFor(() => expect(screen.queryByText('Not updated')).toBeNull());
  });

  it('keeps late previous-date responses out of the selected date register', async () => {
    const old = deferred<Transaction[]>();
    vi.mocked(ledgerService.getTransactionsForDate).mockReturnValueOnce(old.promise).mockResolvedValueOnce([]);
    const { result, rerender } = renderHook(({ date }) => useCashbookDay(date), { initialProps: { date: '2026-12-03' } });
    rerender({ date: '2026-12-04' });
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => old.resolve([transaction]));
    expect(result.current.date).toBe('2026-12-04');
    expect(result.current.transactions).toEqual([]);
  });
});

describe('Cashbook activity pagination', () => {
  it('shows newest entries first and reaches every record without expanding the list', async () => {
    const entries = Array.from({ length: 14 }, (_, index) => ({ ...transaction, id: String(index), note: 'Entry ' + index }));
    render(<CashbookRegister transactions={entries} drafts={[]} accounts={[account]}
      busy={false} loading={false} error={null} onPost={vi.fn()} onRetry={vi.fn()} onEntries={vi.fn()} />);
    expect(screen.getByText('Entry 13')).toBeInTheDocument();
    expect(screen.queryByText('Entry 0')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Next activity page' }));
    expect(screen.getByText('Entry 7')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next activity page' }));
    expect(screen.getByText('Entry 0')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next activity page' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Previous activity page' }));
    expect(screen.getByText('Entry 7')).toBeInTheDocument();
  });
  it('reads today transactions even when the form uses an older date', async () => {
    const { result } = renderHook(() => useCashbookDay('2026-12-01', '2026-12-03'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(ledgerService.getTransactionsForDate).toHaveBeenCalledExactlyOnceWith('2026-12-03');
    expect(ledgerService.getTransactionDrafts).toHaveBeenCalledWith('2026-12-01');
    expect(ledgerService.getTransactionDrafts).toHaveBeenCalledWith('2026-12-03');
  });
});

describe('Compact cashbook activity rows', () => {
  it('prefers the category and preserves timestamp, amount and accessible type without account wording', () => {
    render(<CashbookRegister transactions={[{ ...transaction, category_name: 'Photocopy', account_name: 'Till',
      created_at: '2026-12-03T05:42:00Z' }]} drafts={[]} accounts={[account]}
      busy={false} loading={false} error={null} onPost={vi.fn()} onRetry={vi.fn()} onEntries={vi.fn()} />);
    expect(screen.getByText('Photocopy')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Income' })).toBeInTheDocument();
    expect(screen.queryByText('Printing order')).toBeNull();
    expect(screen.queryByText(/Income · Till/)).toBeNull();
    expect(screen.getByText(/10:42\s*AM/i)).toBeInTheDocument();
  });
});

import React from 'react';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCashbookDay } from '../src/components/chat/useCashbookDay';
import { CashbookRegister } from '../src/components/chat/CashbookRegister';
import { ledgerService, OFFLINE_SYNC_COMPLETE_EVENT } from '../src/services/ledgerService';
import type { LedgerAccount, Transaction } from '../src/types/ledger';
import { SEED_CATEGORIES } from '../src/parser';
import { LOCAL_LEDGER_CHANGE_EVENT } from '../src/lib/ledgerRefresh';
import { WorkspaceReadProvider } from '../src/context/WorkspaceReadCache';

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
  it('keeps loaded entries without retry warnings when returning from another website', async () => {
    render(<View />);
    await screen.findByText('Printing order');
    vi.mocked(ledgerService.getTransactionsForDate).mockRejectedValue(new Error('Should not reload'));
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('online'));
      window.dispatchEvent(new Event('shop-pro:cloud-session-ready'));
      window.dispatchEvent(new CustomEvent(OFFLINE_SYNC_COMPLETE_EVENT, { detail: { syncedCount: 0, errors: [] } }));
      await new Promise(resolve => setTimeout(resolve, 180));
    });
    expect(ledgerService.getTransactionsForDate).toHaveBeenCalledTimes(1);
    expect(ledgerService.getPaymentAccounts).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Printing order')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('reads fresh activity when navigation opens the page again, even with a cached snapshot', async () => {
    const { rerender } = render(<WorkspaceReadProvider><View /></WorkspaceReadProvider>);
    await screen.findByText('Printing order');
    rerender(<WorkspaceReadProvider><div>Another page</div></WorkspaceReadProvider>);
    vi.mocked(ledgerService.getTransactionsForDate).mockResolvedValue([{ ...transaction, note: 'New order' }]);
    rerender(<WorkspaceReadProvider><View /></WorkspaceReadProvider>);
    await screen.findByText('New order');
    expect(screen.queryByText('Printing order')).toBeNull();
    expect(ledgerService.getTransactionsForDate).toHaveBeenCalledTimes(2);
  });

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
    await screen.findByRole('button', { name: 'Retry activity' });
    expect(screen.getByLabelText('Activity unavailable')).toHaveTextContent('—');
    expect(screen.queryByText('No entries on this date.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry activity' }));
    await screen.findByText('Printing order');
    expect(ledgerService.getPaymentAccounts).toHaveBeenCalledTimes(1);
  });

  it('hides amounts and retains Retry after a refresh error', async () => {
    render(<View />);
    await screen.findByText('Printing order');
    vi.mocked(ledgerService.getTransactionsForDate).mockRejectedValueOnce(new Error('Connection lost.'));
    await act(async () => { window.dispatchEvent(new Event(LOCAL_LEDGER_CHANGE_EVENT)); });
    expect(await screen.findByRole('button', { name: 'Retry activity' })).toBeInTheDocument();
    expect(screen.queryByText('Printing order')).toBeNull();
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

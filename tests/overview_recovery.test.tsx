import React from 'react';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LedgerDashboardView } from '../src/components/dashboard/LedgerDashboardView';
import { useOverviewData } from '../src/components/dashboard/useOverviewData';
import { useOverviewComparison } from '../src/components/dashboard/useOverviewComparison';
import { ledgerService } from '../src/services/ledgerService';
import { loadPeriodAnalytics } from '../src/services/periodAnalyticsService';
import { LOCAL_LEDGER_CHANGE_EVENT } from '../src/lib/ledgerRefresh';
import type { DailySummary, LedgerAccount } from '../src/types/ledger';

const setCurrentView = vi.fn();
vi.mock('../src/context/AppContext', () => ({ useApp: () => ({ startNewEntry: vi.fn(), setCurrentView }) }));
vi.mock('../src/services/ledgerService', () => ({
  OFFLINE_SYNC_COMPLETE_EVENT: 'offline-sync-complete',
  ledgerService: { getFilteredTransactions: vi.fn(async () => ({ transactions: [], count: 0 })), getPaymentAccounts: vi.fn(), getDailySummary: vi.fn(), getCategoryBreakdown: vi.fn(),
    subscribeToLiveTransactions: vi.fn(() => () => {}) },
}));
vi.mock('../src/services/periodAnalyticsService', () => ({ loadPeriodAnalytics: vi.fn() }));
vi.mock('../src/components/dashboard/OverviewAreaChart', () => ({ OverviewAreaChart: () => <div>Cash flow chart</div> }));
vi.mock('../src/components/charts/EChart', () => ({ EChart: () => null }));

const summary: DailySummary = { business_date: '2026-12-03', income_paisa: 30001, expense_paisa: 10002,
  net_profit_paisa: 19999, capital_in_paisa: 0, withdrawal_paisa: 0, adjustment_in_paisa: 0,
  adjustment_out_paisa: 0, transaction_count: 2 };
const account: LedgerAccount = { id: 'cash', organization_id: 'shop', name: 'Till', type: 'CASH',
  balance_paisa: 19999, current_balance: 199.99, opening_balance: 0, is_active: true, is_default: true, created_at: '' };
const categories = [{ business_date: '2026-12-03', type: 'expense' as const, category_id: 'paper',
  category_name: 'Paper', total_paisa: 10002, entry_count: 1 }];
const analytics = { totals: summary, categories: [], trend: [] };
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(ledgerService.getPaymentAccounts).mockResolvedValue([account]);
  vi.mocked(ledgerService.getDailySummary).mockResolvedValue(summary);
  vi.mocked(ledgerService.getCategoryBreakdown).mockResolvedValue(categories);
  vi.mocked(loadPeriodAnalytics).mockResolvedValue(analytics);
});

describe('Overview source recovery', () => {
  it('groups negative account balances separately while including them in the combined balance', async () => {
    vi.mocked(ledgerService.getPaymentAccounts).mockResolvedValue([
      { ...account, balance_paisa: 20000 }, { ...account, id: 'bank', name: 'Overdrawn bank', type: 'BANK', balance_paisa: -10001 },
    ]);
    render(<LedgerDashboardView />);
    const positive = await screen.findByRole('list', { name: 'Current balances by account' });
    expect(positive).toHaveTextContent('Till'); expect(positive).not.toHaveTextContent('Overdrawn bank');
    expect(screen.getByRole('list', { name: 'Zero and negative account balances' })).toHaveTextContent('Overdrawn bank');
    expect(screen.getByRole('region', { name: 'Current account balance' })).toHaveTextContent('Rs 99.99');
    expect(screen.getByRole('heading', { name: 'Zero & negative balances' })).toBeTruthy();
  });
  it('loads period totals without waiting for accounts and lets the user open Accounts', async () => {
    const pending = deferred<LedgerAccount[]>();
    vi.mocked(ledgerService.getPaymentAccounts).mockReturnValue(pending.promise);
    render(<LedgerDashboardView />);
    await waitFor(() => expect(screen.getByText('Rs 300.01')).toBeTruthy());
    expect(screen.getByText('Loading accounts…')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'View accounts' }));
    expect(setCurrentView).toHaveBeenCalledWith('accounts');
    await act(async () => pending.resolve([account]));
  });

  it('keeps totals and categories usable after an account failure, then retries only accounts', async () => {
    vi.mocked(ledgerService.getPaymentAccounts).mockRejectedValueOnce(new Error('Connection lost.'));
    render(<LedgerDashboardView />);
    const retry = await screen.findByRole('button', { name: 'Retry accounts' });
    expect(screen.getByText('Rs 300.01')).toBeTruthy();
    expect(screen.getByRole('list', { name: 'Expense totals by category' })).toBeTruthy();
    retry.focus();
    fireEvent.click(retry);
    await screen.findByRole('list', { name: 'Current balances by account' });
    expect(ledgerService.getDailySummary).toHaveBeenCalledTimes(1);
    expect(ledgerService.getCategoryBreakdown).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Overview' }));
  });

  it('retries categories without replacing a valid period total or claiming no expenses', async () => {
    vi.mocked(ledgerService.getCategoryBreakdown).mockRejectedValueOnce(new Error('Category read failed.'));
    render(<LedgerDashboardView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Retry categories' }));
    await screen.findByRole('list', { name: 'Expense totals by category' });
    expect(screen.queryByText('No expenses for this period.')).toBeNull();
    expect(screen.getByText('Rs 300.01')).toBeTruthy();
    expect(ledgerService.getDailySummary).toHaveBeenCalledTimes(1);
    expect(ledgerService.getPaymentAccounts).toHaveBeenCalledTimes(1);
  });

  it('keeps accounts and categories available when totals fail; retry recovers totals', async () => {
    vi.mocked(ledgerService.getDailySummary).mockRejectedValueOnce(new Error('Totals could not be verified.'));
    render(<LedgerDashboardView />);
    const retry = await screen.findByRole('button', { name: 'Retry totals' });
    expect(screen.getByRole('list', { name: 'Current balances by account' })).toHaveTextContent('Till');
    expect(screen.getByRole('list', { name: 'Expense totals by category' })).toBeTruthy();
    expect(screen.queryByText('Rs 0')).toBeNull();
    fireEvent.click(retry);
    await screen.findByText('Rs 300.01');
    expect(ledgerService.getPaymentAccounts).toHaveBeenCalledTimes(1);
  });

  it('rejects an unsafe combined balance while retaining valid period totals', async () => {
    vi.mocked(ledgerService.getPaymentAccounts).mockResolvedValue([
      { ...account, balance_paisa: Number.MAX_SAFE_INTEGER }, { ...account, id: 'bank', balance_paisa: 1 },
    ]);
    render(<LedgerDashboardView />);
    await screen.findByText(/combined balance exceeds/);
    expect(screen.getByText('Rs 300.01')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'View accounts' })).toBeTruthy();
  });

  it('does not let late summary/category responses replace a newly selected period', async () => {
    const oldSummary = deferred<DailySummary>();
    const oldCategories = deferred<typeof categories>();
    vi.mocked(ledgerService.getDailySummary).mockReturnValueOnce(oldSummary.promise);
    vi.mocked(ledgerService.getCategoryBreakdown).mockReturnValueOnce(oldCategories.promise);
    const { result, rerender } = renderHook(({ date }) => useOverviewData(true, date, date), {
      initialProps: { date: '2026-12-02' },
    });
    rerender({ date: '2026-12-03' });
    await waitFor(() => expect(result.current.summary).toBe(summary));
    await act(async () => {
      oldSummary.resolve({ ...summary, income_paisa: 99 });
      oldCategories.resolve([]);
    });
    expect(result.current.summary).toBe(summary);
    expect(result.current.categories).toBe(categories);
    expect(ledgerService.getPaymentAccounts).toHaveBeenCalledTimes(1);
  });

  it('refreshes mounted accounts and totals after a local ledger change', async () => {
    const { result } = renderHook(() => useOverviewData(true, '2026-12-03', '2026-12-03'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    const previousVersion = result.current.comparisonVersion;
    act(() => window.dispatchEvent(new Event(LOCAL_LEDGER_CHANGE_EVENT)));
    await waitFor(() => expect(ledgerService.getDailySummary).toHaveBeenCalledTimes(2));
    expect(ledgerService.getPaymentAccounts).toHaveBeenCalledTimes(2);
    expect(result.current.comparisonVersion).toBeGreaterThan(previousVersion);
  });
});

describe('Overview comparison recovery', () => {
  it('retries a failed comparison directly and clears previous totals while refreshing', async () => {
    vi.mocked(loadPeriodAnalytics).mockRejectedValueOnce(new Error('Connection lost.'));
    const { result, rerender } = renderHook(({ version }) => useOverviewComparison(true, '2026-12-03', '2026-12-03', version), {
      initialProps: { version: 0 },
    });
    await waitFor(() => expect(result.current.error).toBe('Comparison unavailable.'));
    await act(async () => { await result.current.retry(); });
    expect(result.current.totals).toBe(summary);
    const pending = deferred<typeof analytics>();
    vi.mocked(loadPeriodAnalytics).mockReturnValueOnce(pending.promise);
    rerender({ version: 1 });
    expect(result.current.totals).toBeUndefined();
    await act(async () => pending.resolve({ ...analytics, totals: { ...summary, income_paisa: 40001 } }));
    expect(result.current.totals?.income_paisa).toBe(40001);
  });

  it('ignores a late comparison after switching the period or disabling comparison', async () => {
    const old = deferred<typeof analytics>();
    vi.mocked(loadPeriodAnalytics).mockReturnValueOnce(old.promise);
    const { result, rerender } = renderHook(({ date, enabled }) => useOverviewComparison(enabled, date, date), {
      initialProps: { date: '2026-12-02', enabled: true },
    });
    rerender({ date: '2026-12-03', enabled: true });
    await waitFor(() => expect(result.current.totals).toBe(summary));
    await act(async () => old.resolve({ ...analytics, totals: { ...summary, income_paisa: 99 } }));
    expect(result.current.totals).toBe(summary);
    rerender({ date: '2026-12-03', enabled: false });
    expect(result.current.totals).toBeUndefined();
  });
});

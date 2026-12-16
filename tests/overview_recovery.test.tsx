import React from 'react';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LedgerDashboardView } from '../src/components/dashboard/LedgerDashboardView';
import { OverviewCashPosition, OverviewExpenseDonut, OverviewValue } from '../src/components/dashboard/OverviewPanels';
import { OverviewAccountChart } from '../src/components/dashboard/OverviewAccountChart';
import { within } from '@testing-library/react';
import { useOverviewData } from '../src/components/dashboard/useOverviewData';
import { useOverviewComparison } from '../src/components/dashboard/useOverviewComparison';
import { ledgerService, OFFLINE_SYNC_COMPLETE_EVENT } from '../src/services/ledgerService';
import { loadPeriodAnalytics } from '../src/services/periodAnalyticsService';
import { getKarachiBusinessDate } from '../src/lib/dates';
import { LOCAL_LEDGER_CHANGE_EVENT } from '../src/lib/ledgerRefresh';
import type { DailySummary, LedgerAccount } from '../src/types/ledger';

const setCurrentView = vi.fn();
vi.mock('../src/context/AppContext', () => ({ useApp: () => ({ startNewEntry: vi.fn(), setCurrentView }) }));
vi.mock('../src/services/ledgerService', () => ({
  OFFLINE_SYNC_COMPLETE_EVENT: 'offline-sync-complete',
  ledgerService: { getPaymentAccounts: vi.fn(), getDailySummary: vi.fn(), getCategoryBreakdown: vi.fn(),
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


// Retain independent account/period recovery coverage for the existing data and account components,
// although the dashboard no longer displays the account-position card.
function AccountRecoveryHarness() {
  const data = useOverviewData(true, '2026-12-03', '2026-12-03');
  const heading = React.useRef<HTMLHeadingElement>(null);
  const summary = data.error || data.loading ? null : data.summary;
  return <><h1 ref={heading} tabIndex={-1}>Overview</h1>
    <OverviewCashPosition accounts={data.accounts} loading={data.accountsLoading} error={data.accountsError}
      onOpen={() => setCurrentView('accounts')} onRetry={() => { void data.loadAccounts().then(() => heading.current?.focus()); }} />
    {data.error && <button onClick={() => void data.loadPeriod()}>Retry totals</button>}
    <OverviewValue amount={summary?.income_paisa} />
    <OverviewExpenseDonut rows={data.categories} total={summary?.expense_paisa} loading={data.categoriesLoading}
      error={data.categoriesError} onRetry={() => void data.loadCategories()} />
  </>;
}

describe('Overview source recovery', () => {
  it('lists overdrafts as signed account balances and includes them in the combined balance', async () => {
    vi.mocked(ledgerService.getPaymentAccounts).mockResolvedValue([
      { ...account, balance_paisa: 20000 }, { ...account, id: 'bank', name: 'Overdrawn bank', type: 'BANK', balance_paisa: -10001 },
    ]);
    render(<AccountRecoveryHarness />);
    const positive = await screen.findByRole('list', { name: 'Current balances by account' });
    expect(positive).toHaveTextContent('Till');
    expect(positive).toHaveTextContent('Overdrawn bank');
    expect(positive).toHaveTextContent('Rs -100.01');
    expect(screen.getByRole('region', { name: 'Current account balance' })).toHaveTextContent('Rs 99.99');
  });
  it('loads period totals without waiting for accounts and lets the user open Accounts', async () => {
    const pending = deferred<LedgerAccount[]>();
    vi.mocked(ledgerService.getPaymentAccounts).mockReturnValue(pending.promise);
    render(<AccountRecoveryHarness />);
    await waitFor(() => expect(screen.getByText('Rs 300.01')).toBeTruthy());
    expect(screen.getByText('Loading accounts…')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'View accounts' }));
    expect(setCurrentView).toHaveBeenCalledWith('accounts');
    await act(async () => pending.resolve([account]));
  });

  it('keeps totals and categories usable after an account failure, then retries only accounts', async () => {
    vi.mocked(ledgerService.getPaymentAccounts).mockRejectedValueOnce(new Error('Connection lost.'));
    render(<AccountRecoveryHarness />);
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
    render(<AccountRecoveryHarness />);
    fireEvent.click(await screen.findByRole('button', { name: 'Retry categories' }));
    await screen.findByRole('list', { name: 'Expense totals by category' });
    expect(screen.queryByText('No expenses for this period.')).toBeNull();
    expect(screen.getByText('Rs 300.01')).toBeTruthy();
    expect(ledgerService.getDailySummary).toHaveBeenCalledTimes(1);
    expect(ledgerService.getPaymentAccounts).toHaveBeenCalledTimes(1);
  });

  it('keeps accounts and categories available when totals fail; retry recovers totals', async () => {
    vi.mocked(ledgerService.getDailySummary).mockRejectedValueOnce(new Error('Totals could not be verified.'));
    render(<AccountRecoveryHarness />);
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
    render(<AccountRecoveryHarness />);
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
    await waitFor(() => expect(result.current.comparisonVersion).toBeGreaterThan(previousVersion));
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

describe('Month-to-date Overview cards', () => {
  it('keeps loaded totals and charts on tab return without another data request', async () => {
    vi.mocked(loadPeriodAnalytics).mockResolvedValue({ ...analytics, trend: [{
      key: '2026-12-03', label: '3 Dec', title: '3 Dec 2026', ...summary,
    }] });
    render(<LedgerDashboardView />);
    const region = screen.getByRole('region', { name: 'Current month Cash Book totals' });
    await within(region).findByText('Rs 300.01');
    vi.mocked(loadPeriodAnalytics).mockRejectedValue(new Error('Should not reload'));
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('online'));
      window.dispatchEvent(new Event('shop-pro:cloud-session-ready'));
      window.dispatchEvent(new CustomEvent(OFFLINE_SYNC_COMPLETE_EVENT, { detail: { syncedCount: 0, errors: [] } }));
      await new Promise(resolve => setTimeout(resolve, 180));
    });
    expect(loadPeriodAnalytics).toHaveBeenCalledTimes(1);
    expect(ledgerService.getPaymentAccounts).toHaveBeenCalledTimes(1);
    expect(within(region).getByText('Rs 300.01')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry monthly totals' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Retry trend' })).toBeNull();
  });

  it('uses the first day of the current month through today and highlights the net result', async () => {
    render(<LedgerDashboardView />);
    const region = screen.getByRole('region', { name: 'Current month Cash Book totals' });
    await within(region).findByText('Rs 300.01');
    const today = getKarachiBusinessDate();
    expect(loadPeriodAnalytics).toHaveBeenCalledExactlyOnceWith({ startDate: `${today.slice(0, 7)}-01`, endDate: today });
    expect(within(region).getByText('Net Result').closest('[data-kind]')).toHaveTextContent('Rs 199.99');
    expect(within(region).getAllByText('This month')).toHaveLength(4);
  });
  it('replaces the account position and duplicate daily metrics in the actual dashboard', async () => {
    render(<LedgerDashboardView />);
    const region = screen.getByRole('region', { name: 'Current month Cash Book totals' });
    await within(region).findByText('Rs 300.01');
    expect(screen.queryByRole('region', { name: 'Current account balance' })).toBeNull();
    expect(within(region).getByText('Transactions')).toBeInTheDocument();
    expect(ledgerService.getPaymentAccounts).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('list', { name: 'Current balances by account' })).toHaveTextContent('Till');
  });
  it('retries failed monthly totals without showing fake zero amounts', async () => {
    vi.mocked(loadPeriodAnalytics).mockRejectedValueOnce(new Error('Unavailable'));
    render(<LedgerDashboardView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Retry monthly totals' }));
    await screen.findByText('Rs 300.01');
  });
});

describe('Overview account distribution', () => {
  it('shows signed actual account balances and net total, not expense categories', () => {
    render(<OverviewAccountChart accounts={[account, { ...account, id: 'bank', name: 'Bank overdraft', balance_paisa: -10000 }]}
      loading={false} error={null} onRetry={vi.fn()} onOpen={vi.fn()} />);
    const list = screen.getByRole('list', { name: 'Current balances by account' });
    expect(list).toHaveTextContent('Rs -100');
    expect(screen.getByLabelText('Rs 99.99')).toBeInTheDocument();
    expect(screen.getByText('Chart shows positive balances only.')).toBeInTheDocument();
  });
  it('limits the default account list to three and links to all accounts', () => {
    const open = vi.fn();
    render(<OverviewAccountChart accounts={Array.from({ length: 6 }, (_, i) => ({ ...account, id: String(i), name: 'Account ' + i }))}
      loading={false} error={null} onRetry={vi.fn()} onOpen={open} />);
    expect(within(screen.getByRole('list', { name: 'Current balances by account' })).getAllByRole('listitem')).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'View 3 more accounts' }));
    expect(open).toHaveBeenCalledTimes(1);
  });
});

describe('Monthly Overview reconciliation', () => {
  it('keeps verified KPIs but refuses inconsistent chart or category breakdowns', async () => {
    render(<LedgerDashboardView />);
    const kpis = within(screen.getByRole('region', { name: 'Current month Cash Book totals' }));
    await kpis.findByText('Rs 300.01');
    expect(screen.getByRole('button', { name: 'Retry trend' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry categories' })).toBeInTheDocument();
    expect(screen.queryByText('Trend unavailable.')).not.toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Income totals by category' })).toBeNull();
  });
});

describe('Custom account balance card', () => {
  it('preserves exact paisa, zero accounts and navigation; hovering highlights the actual balance', () => {
    const openAccount = vi.fn();
    render(<OverviewAccountChart accounts={[{ ...account, balance_paisa: 469050 },{ ...account,id:'bank',name:'Bank',balance_paisa:153100 },{ ...account,id:'empty',name:'Empty wallet',balance_paisa:0 }]} loading={false} error={null} onRetry={vi.fn()} onOpen={vi.fn()} onAccount={openAccount} />);
    const list = within(screen.getByRole('list',{name:'Current balances by account'}));
    expect(list.getByText('Rs 4,690.50')).toBeInTheDocument();
    expect(list.getByText('0%')).toBeInTheDocument();
    expect(screen.getByLabelText('Rs 6,221.50')).toHaveTextContent(/^6,221\.50$/);
    const card = screen.getByRole('region', {name:'Account balances'});
    expect(card.querySelector('.ab-track')).toBeNull();
    expect(card.querySelector('.ab-center-sub')).toBeNull();
    expect(card.querySelector('.ab-center-value small')).toBeNull();
    const bank = list.getByRole('button',{name:/Bank/});
    fireEvent.mouseEnter(bank);
    expect(screen.getByLabelText('Rs 1,531')).toBeInTheDocument();
    fireEvent.mouseLeave(bank);
    expect(screen.getByLabelText('Rs 6,221.50')).toBeInTheDocument();
    fireEvent.click(bank);
    expect(openAccount).toHaveBeenCalledWith('bank');
  });
});

describe('Account balance count-up formatting', () => {
  it.each([777100, 777150])('shows whole rupees during animation and the exact final balance (%i paisa)', balance => {
    let intersection!: IntersectionObserverCallback;
    let nextFrame: FrameRequestCallback | undefined;
    vi.stubGlobal('IntersectionObserver', class {
      constructor(callback: IntersectionObserverCallback) { intersection = callback; }
      observe() {}
      disconnect() {}
    });
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { nextFrame = callback; return 1; });
    vi.stubGlobal('cancelAnimationFrame', () => { nextFrame = undefined; });
    const view = render(<OverviewAccountChart accounts={[{ ...account, balance_paisa: balance }]} loading={false} error={null} onRetry={vi.fn()} onOpen={vi.fn()} />);
    try {
      const center = view.container.querySelector('.ab-center-value')!;
      act(() => intersection([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver));
      act(() => nextFrame?.(100));
      for (const time of [250, 500, 900, 1399]) {
        act(() => nextFrame?.(time));
        expect(center.textContent).toMatch(/^[0-9,]+$/);
      }
      act(() => nextFrame?.(1400));
      expect(center.textContent).toBe(balance === 777100 ? '7,771' : '7,771.50');
    } finally {
      view.unmount();
      vi.unstubAllGlobals();
    }
  });
});

describe("Stable monthly Overview revalidation", () => {
  it("keeps the last complete result visible while the same month refreshes, then updates it", async () => {
    const pending = deferred<typeof analytics>();
    const { result } = renderHook(() => useOverviewData(false, "2026-12-01", "2026-12-14"));
    await waitFor(() => expect(result.current.summary).toBe(summary));
    vi.mocked(loadPeriodAnalytics).mockReturnValueOnce(pending.promise);
    act(() => { void result.current.loadPeriod(); });
    expect(result.current.loading).toBe(false);
    expect(result.current.refreshing).toBe(true);
    expect(result.current.summary).toBe(summary);
    const next = { ...summary, income_paisa: 31001, net_profit_paisa: 20999 };
    await act(async () => { pending.resolve({ ...analytics, totals: next }); });
    expect(result.current.summary).toBe(next);
    expect(result.current.refreshing).toBe(false);
  });
});

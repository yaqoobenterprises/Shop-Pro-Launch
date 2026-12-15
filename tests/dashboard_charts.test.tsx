import * as supabase from "../src/lib/supabase";
import { getSecurityPrincipal } from "../src/lib/security";
import { summarizeReport } from "../src/services/reportsV2Service";
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { LedgerDashboardView } from '../src/components/dashboard/LedgerDashboardView';
import { ledgerService } from '../src/services/ledgerService';
import type { LedgerAccount, Transaction } from '../src/types/ledger';
import { getKarachiBusinessDate } from '../src/lib/dates';

vi.mock('../src/context/AppContext', () => ({
  useApp: () => ({ startNewEntry: vi.fn(), setCurrentView: vi.fn() }),
}));

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const makeTransaction = (id: string, type: Transaction['type'], amountPaisa: number, date: string): Transaction => ({
  id, type, amount_paisa: amountPaisa, category_id: type === 'income' ? 'category-print' : 'category-paper',
  category_name: type === 'income' ? 'Printing' : 'Paper', account_id: 'account-cash', account_name: 'Till Cash',
  business_date: date, device_entry_time: `${date}T12:00:00.000Z`, note: null,
  raw_text: type === 'income' ? 'Printing received 300' : 'Paper purchase 100', status: 'active',
  idempotency_key: id, created_by: 'owner', created_by_name: 'Owner',
  created_at: `${date}T12:00:00.000Z`, updated_at: `${date}T12:00:00.000Z`,
});
function mockReport(records: Transaction[]) {
  vi.spyOn(supabase, "isSupabaseConfigured").mockReturnValue(true);
  vi.spyOn(supabase, "hasConfiguredCloudSession").mockResolvedValue(true);
  const today = getKarachiBusinessDate();
  const report = summarizeReport(records, {
    fromDate: today.slice(0,8)+"01", toDate: today, type: "all", categoryId: "all", accountId: "all",
  }, "auto");
  return vi.spyOn(supabase.getSupabaseClient(),"rpc").mockResolvedValue({
    data: { organizationId: getSecurityPrincipal()?.organizationId, revision: "7", asOf: new Date().toISOString(), report, comparison: null },
    error: null,
  } as never);
}
describe('real-data dashboard charts', () => {
  it('shows expense categories, not income categories', async () => {
    const cachedAccount: LedgerAccount = {
      id: 'account-cash',
      organization_id: 'shop-1',
      name: 'Till Cash',
      type: 'CASH',
      balance_paisa: 125_000,
      current_balance: 1250,
      opening_balance: 0,
      is_active: true,
      is_default: true,
      created_at: '',
      balance_source: 'cached',
    };
    vi.spyOn(ledgerService, 'getPaymentAccounts').mockResolvedValue([cachedAccount, {
      ...cachedAccount, id: 'account-pending', name: 'Pending bank', balance_source: 'pending', is_default: false,
    }]);
    const today = getKarachiBusinessDate();
    const read = mockReport([
      { ...makeTransaction('expense', 'expense', 10000, today), category_name: 'Store Supplies' },
      { ...makeTransaction('income', 'income', 20000, today), category_name: 'Service Income' },
    ]);
    render(<LedgerDashboardView />);

    const expenses = await screen.findByRole('list', {
      name: 'Expense breakdown by category',
    });
    expect(expenses.textContent).toContain('Store Supplies');
    expect(expenses.textContent).not.toContain('Service Income');
    expect(screen.getByRole('region', { name: 'Account balances' })).toBeInTheDocument();
    expect(expenses.querySelectorAll('li')).toHaveLength(1);
    expect(read).toHaveBeenCalledTimes(1);
    const balances = await screen.findByRole('list', { name: 'Current balances by account' });
    expect(balances).toHaveTextContent('Till Cash');
    expect(balances).not.toHaveTextContent('Pending bank');
    expect(screen.getByText('Last saved account balances')).toBeInTheDocument();
  });

  it('shows an explicit empty state instead of drawing a zero-filled expense chart', async () => {
    vi.spyOn(ledgerService, 'getPaymentAccounts').mockResolvedValue([]);
    vi.spyOn(ledgerService, 'getDailySummary').mockResolvedValue({
      business_date: '2026-10-11',
      income_paisa: 0,
      expense_paisa: 0,
      net_profit_paisa: 0,
      capital_in_paisa: 0,
      withdrawal_paisa: 0,
      adjustment_in_paisa: 0,
      adjustment_out_paisa: 0,
      transaction_count: 0,
    });
    vi.spyOn(ledgerService, 'getCategoryBreakdown').mockResolvedValue([]);

    mockReport([]);
    render(<LedgerDashboardView />);

    await waitFor(() => expect(
      screen.getAllByText(/No expenses for this period/)[0],
    ).toBeTruthy());
    expect(screen.queryByRole('list', { name: 'Expense totals by category' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Current account balance' })).toBeNull();
  });

  it('plots the current month and removes the overview period toolbar', async () => {
    const today = getKarachiBusinessDate();
    vi.spyOn(ledgerService, 'getPaymentAccounts').mockResolvedValue([]);
    const allTransactions = mockReport([
      makeTransaction('income-month', 'income', 30_000, today),
      makeTransaction('expense-month', 'expense', 10_000, today),
    ]);

    render(<LedgerDashboardView />);
    expect(screen.queryByRole('button', { name: 'Week' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Custom' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Cash Book movement' })).toBeNull();
    expect(screen.getAllByRole('heading', { name: 'Expenses by category' })).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'Account balances' })).toBeInTheDocument();
    expect(screen.queryByText('Chart data')).toBeNull();
    const start = `${today.slice(0, 7)}-01`;

    await waitFor(() => expect(screen.getByText('Rs 300', { selector: 'td:nth-child(2)' })).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Bars' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Lines' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Next chart date' })).toBeNull();
    expect(screen.getByText('Rs 100', { selector: 'td:nth-child(3)' })).toBeTruthy();
    expect(allTransactions).toHaveBeenCalledTimes(1);
    expect(allTransactions).toHaveBeenCalledWith("cashbook_read_report", expect.objectContaining({
      p_filters: expect.objectContaining({ startDate: start, endDate: today, status: "active" }),
    }));
  });
});

describe('One month-to-date source for all Overview financial cards', () => {
  it.each([
    { viewport: 'phone', roomy: false },
    { viewport: 'desktop', roomy: true },
  ])('shows the top five categories on $viewport while keeping full monthly totals', async ({ roomy }) => {
    vi.stubGlobal('matchMedia', (media: string) => ({
      media, matches: media === '(min-width: 1200px) and (min-height: 900px)' && roomy,
      addEventListener: vi.fn(), removeEventListener: vi.fn(),
      addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(), onchange: null,
    }));
    const today = getKarachiBusinessDate();
    const start = `${today.slice(0, 7)}-01`;
    const income = Array.from({ length: 6 }, (_, i) => ({
      ...makeTransaction('in-' + i, 'income', 10000 * (i + 1), i === 0 ? start : today),
      category_id: 'income-' + i, category_name: 'Income category ' + i,
    }));
    const expenses = Array.from({ length: 6 }, (_, i) => ({
      ...makeTransaction('out-' + i, 'expense', 1000 * (i + 1), i === 0 ? start : today),
      category_id: 'expense-' + i, category_name: 'Expense category ' + i,
    }));
    vi.spyOn(ledgerService, 'getPaymentAccounts').mockResolvedValue([]);
    const read = mockReport([...income, ...expenses]);
    render(<LedgerDashboardView />);
    const kpis = within(screen.getByRole('region', { name: 'Current month Cash Book totals' }));
    expect(await kpis.findByText('Rs 2,100')).toBeInTheDocument();
    expect(kpis.getByText('Rs 210')).toBeInTheDocument();
    expect(kpis.getByText('Rs 1,890')).toBeInTheDocument();
    for (const [listName, prefix] of [['Income totals by category', 'Income'], ['Expense breakdown by category', 'Expense']]) {
      const list = within(await screen.findByRole('list', { name: listName }));
      const items = list.getAllByRole('listitem');
      expect(items).toHaveLength(5);
      expect(items[0]).toHaveTextContent(prefix + ' category 5');
      expect(items[0]).toHaveTextContent('28.6%');
      expect(items[1]).toHaveTextContent('23.8%');
      expect(list.queryByText(prefix + ' category 0')).toBeNull();
      expect(items[4]).toHaveTextContent(prefix + ' category 1');
      expect(items[4]).toHaveTextContent('9.5%');
    }
    expect(screen.queryByText(/more categories/i)).toBeNull();
    expect(read).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledWith("cashbook_read_report", expect.objectContaining({
      p_filters: expect.objectContaining({ startDate: start, endDate: today, status: "active" }),
    }));
  });
});

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { LedgerDashboardView } from '../src/components/dashboard/LedgerDashboardView';
import { ledgerService } from '../src/services/ledgerService';
import type { Transaction } from '../src/types/ledger';
import { getKarachiBusinessDate } from '../src/lib/dates';

vi.mock('../src/context/AppContext', () => ({
  useApp: () => ({ startNewEntry: vi.fn(), setCurrentView: vi.fn() }),
}));

afterEach(() => vi.restoreAllMocks());

const makeTransaction = (id: string, type: Transaction['type'], amountPaisa: number, date: string): Transaction => ({
  id, type, amount_paisa: amountPaisa, category_id: type === 'income' ? 'category-print' : 'category-paper',
  category_name: type === 'income' ? 'Printing' : 'Paper', account_id: 'account-cash', account_name: 'Till Cash',
  business_date: date, device_entry_time: `${date}T12:00:00.000Z`, note: null,
  raw_text: type === 'income' ? 'Printing received 300' : 'Paper purchase 100', status: 'active',
  idempotency_key: id, created_by: 'owner', created_by_name: 'Owner',
  created_at: `${date}T12:00:00.000Z`, updated_at: `${date}T12:00:00.000Z`,
});
describe('real-data dashboard charts', () => {
  it('shows expense categories, not income categories', async () => {
    vi.spyOn(ledgerService, 'getPaymentAccounts').mockResolvedValue([{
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
    }]);
    vi.spyOn(ledgerService, 'getDailySummary').mockResolvedValue({
      business_date: '2026-10-11',
      income_paisa: 0,
      expense_paisa: 10_000,
      net_profit_paisa: -10_000,
      capital_in_paisa: 0,
      withdrawal_paisa: 0,
      adjustment_in_paisa: 0,
      adjustment_out_paisa: 0,
      transaction_count: 1,
    });
    vi.spyOn(ledgerService, 'getCategoryBreakdown').mockResolvedValue([
      {
        business_date: '2026-10-11',
        type: 'expense',
        category_id: 'category-supplies',
        category_name: 'Store Supplies',
        total_paisa: 10_000,
        entry_count: 1,
      },
      {
        business_date: '2026-10-11',
        type: 'income',
        category_id: 'category-services',
        category_name: 'Service Income',
        total_paisa: 20_000,
        entry_count: 2,
      },
    ]);

    vi.spyOn(ledgerService, 'getAllFilteredTransactions').mockResolvedValue([]);
    render(<LedgerDashboardView />);

    const expenses = await screen.findByRole('list', {
      name: 'Expense breakdown by category',
    });
    expect(expenses.textContent).toContain('Store Supplies');
    expect(expenses.textContent).not.toContain('Service Income');
    expect(screen.getByRole('region', { name: 'Account balances' })).toBeInTheDocument();
    expect(expenses.querySelectorAll('li')).toHaveLength(1);
    expect(await screen.findByRole('list', { name: 'Current balances by account' })).toHaveTextContent('Till Cash');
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

    vi.spyOn(ledgerService, 'getAllFilteredTransactions').mockResolvedValue([]);
    render(<LedgerDashboardView />);

    await waitFor(() => expect(
      screen.getAllByText(/No expenses for this period/)[0],
    ).toBeTruthy());
    expect(screen.queryByRole('list', { name: 'Expense totals by category' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Current account balance' })).toBeNull();
  });

  it('plots the last seven days and removes the overview period toolbar', async () => {
    const today = getKarachiBusinessDate();
    vi.spyOn(ledgerService, 'getPaymentAccounts').mockResolvedValue([]);
    const allTransactions = vi.spyOn(ledgerService, 'getAllFilteredTransactions').mockResolvedValue([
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
    const start = new Date(`${today}T00:00:00Z`);
    start.setUTCDate(start.getUTCDate() - 6);

    await waitFor(() => expect(screen.getByTitle('Income: Rs 300')).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Bars' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Lines' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Next chart date' })).toBeNull();
    expect(screen.getByTitle('Expenses: Rs 100')).toBeTruthy();
    expect(allTransactions).toHaveBeenCalledWith({
      startDate: start.toISOString().slice(0, 10),
      endDate: today,
      status: 'active',
    }, { requireCloudSource: true });
  });
});

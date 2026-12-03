import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { OverviewMovement, overviewMovements } from '../src/components/dashboard/OverviewMovement';
import { OverviewIncomeSources } from '../src/components/dashboard/OverviewIncomeSources';
import { CategoryDonut } from '../src/components/charts/CategoryDonut';
import { OverviewPeriodControls } from '../src/components/dashboard/OverviewPeriodControls';
import type { CategoryBreakdown } from '../src/types/ledger';

vi.mock('../src/components/charts/EChart', () => ({ EChart: ({ label, option, onSelect }: { label: string; option: { yAxis?: { data?: string[] } }; onSelect?: (index: number) => void }) => <div role="img" aria-label={label}>{option.yAxis?.data?.map((name, index) => <button key={name} onClick={() => onSelect?.(index)}>{`Chart: ${name}`}</button>)}</div> }));
const totals = { net_profit_paisa: 10001, capital_in_paisa: 30002, withdrawal_paisa: 20003,
  adjustment_in_paisa: 104, adjustment_out_paisa: 5 };
const income: CategoryBreakdown = { business_date: '2026-12-03', type: 'income', category_id: 'print',
  category_name: 'Printing', total_paisa: 30091, entry_count: 3 };

describe('Overview financial understanding', () => {
  it('separates operating result, owner money and corrections with exact signed contributions', () => {
    expect(overviewMovements(totals)?.net).toBe(20099);
    expect(overviewMovements(totals)?.rows.map(row => row.amount)).toEqual([10001, 30002, -20003, 104, -5]);
    render(<OverviewMovement totals={totals} loading={false} unavailable={false} range="This week" />);
    expect(screen.getByText('Rs 200.99')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Owner withdrawals Rs -200.03' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Owner withdrawals Rs -200.03' }));
    expect(screen.getByRole('status')).toHaveTextContent('separate from operating expenses');
    expect(screen.getByText(/Transfers between shop accounts do not change/)).toBeTruthy();
    expect(screen.getByText(/not the current account balance/)).toBeTruthy();
  });

  it('supports negative operating results and net outflows', () => {
    const result = overviewMovements({ ...totals, net_profit_paisa: -10001, capital_in_paisa: 0 });
    expect(result?.net).toBe(-29905);
    expect(result?.rows[0].amount).toBe(-10001);
  });

  it('keeps one-source movement compact while retaining zero contributions on request', () => {
    render(<OverviewMovement totals={{ ...totals, capital_in_paisa: 0, withdrawal_paisa: 0,
      adjustment_in_paisa: 0, adjustment_out_paisa: 0 }} loading={false} unavailable={false} range="Today" />);
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText('All recorded movement comes from net result.')).toBeTruthy();
    const contributions = screen.getByRole('list', { name: 'Exact contributions to money movement' });
    expect(within(contributions).getAllByRole('button')).toHaveLength(1);
    fireEvent.click(screen.getByText('4 types with no movement'));
    expect(screen.getByText('Owner withdrawals')).toBeVisible();
    expect(screen.getAllByText('Rs 0')).toHaveLength(4);
  });

  it('maps chart selection after zero rows are removed, including when the net result is zero', () => {
    render(<OverviewMovement totals={{ ...totals, net_profit_paisa: 0, adjustment_in_paisa: 0,
      adjustment_out_paisa: 0 }} loading={false} unavailable={false} range="Today" />);
    expect(screen.queryByRole('button', { name: 'Chart: Net result' })).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Capital added');
    fireEvent.click(screen.getByRole('button', { name: 'Chart: Owner withdrawals' }));
    expect(screen.getByRole('status')).toHaveTextContent('Owner withdrawals');
    expect(screen.getByRole('button', { name: 'Owner withdrawals Rs -200.03' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('checks the aggregate with exact integers before converting it to a display amount', () => {
    expect(overviewMovements({ ...totals, net_profit_paisa: Number.MAX_SAFE_INTEGER, capital_in_paisa: 1,
      withdrawal_paisa: 0, adjustment_in_paisa: 0, adjustment_out_paisa: 0 })?.net).toBeNull();
    expect(overviewMovements({ ...totals, net_profit_paisa: 1.5 })).toBeNull();
  });

  it('does not draw zero-filled movement charts for loading, unavailable or empty sources', () => {
    const { rerender } = render(<OverviewMovement totals={null} loading unavailable={false} range="Today" />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading money movement');
    expect(screen.queryByRole('img')).toBeNull();
    rerender(<OverviewMovement totals={null} loading={false} unavailable range="Today" />);
    expect(screen.getByText('Money movement unavailable.')).toBeTruthy();
    rerender(<OverviewMovement totals={{ net_profit_paisa: 0, capital_in_paisa: 0, withdrawal_paisa: 0,
      adjustment_in_paisa: 0, adjustment_out_paisa: 0 }} loading={false} unavailable={false} range="Today" />);
    expect(screen.getByText('No money movement recorded for this period.')).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('plots income categories independently from expenses and reports mismatched coverage', () => {
    render(<OverviewIncomeSources breakdowns={[income, { ...income, type: 'expense', category_name: 'Paper', category_id: 'paper' }]}
      loading={false} error={null} incomePaisa={40000} range="This month" onRetry={vi.fn()} />);
    const list = screen.getByRole('list', { name: 'Income totals by category' });
    expect(list).toHaveTextContent('Printing'); expect(list).not.toHaveTextContent('Paper');
    expect(screen.getByText(/Income categories do not match/)).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText(/One income source for this period/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Printing/ }));
    expect(screen.getByText('Selected category')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Printing/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('keeps missing, loading and failed income sources distinct and retries the supporting read', () => {
    const retry = vi.fn();
    const { rerender } = render(<OverviewIncomeSources breakdowns={[]} loading error={null} range="Today" onRetry={retry} />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading income sources');
    rerender(<OverviewIncomeSources breakdowns={[]} loading={false} error="Read failed" range="Today" onRetry={retry} />);
    expect(screen.queryByText('No income for this period.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry income sources' })); expect(retry).toHaveBeenCalledOnce();
    rerender(<OverviewIncomeSources breakdowns={[]} loading={false} error={null} range="Today" onRetry={retry} />);
    expect(screen.getByText('No income for this period.')).toBeTruthy();
  });

  it('does not claim no income when category coverage is missing or amounts are invalid', () => {
    const { rerender } = render(<OverviewIncomeSources breakdowns={[]} loading={false} error={null} incomePaisa={30091} range="Today" onRetry={vi.fn()} />);
    expect(screen.getByText(/Income is recorded, but its category breakdown is missing/)).toBeTruthy();
    expect(screen.queryByText('No income for this period.')).toBeNull();
    rerender(<OverviewIncomeSources breakdowns={[{ ...income, total_paisa: NaN }]} loading={false} error={null} range="Today" onRetry={vi.fn()} />);
    expect(screen.getByRole('status')).toHaveTextContent('Category amounts could not be verified');
    expect(screen.queryByText('No income for this period.')).toBeNull();
  });

  it('describes account distribution as accounts and supports exact keyboard-operable legend selection', () => {
    render(<CategoryDonut label="Positive balances" itemKind="account" listLabel="Current balances by account"
      items={[{ key: 'cash', label: 'Till', amountPaisa: Number.MAX_SAFE_INTEGER }]} />);
    expect(screen.getByText('1 account')).toBeTruthy();
    expect(screen.getByRole('img')).toHaveAccessibleName(/account distribution/);
    expect(screen.getByRole('button', { name: /Till/ })).toHaveTextContent('90,071,992,547,409.91');
    fireEvent.click(screen.getByRole('button', { name: /Till/ }));
    expect(screen.getByText('Selected account')).toBeTruthy();
  });

  it('keeps a multi-source distribution and its exact legend in compact mode', () => {
    render(<CategoryDonut compact label="Income" items={[{ key: 'a', label: 'Printing', amountPaisa: 10001 },
      { key: 'b', label: 'Binding', amountPaisa: 100 }]} />);
    expect(screen.getByRole('img')).toHaveAccessibleName(/Income category distribution/);
    expect(screen.getByRole('button', { name: /Printing/ })).toHaveTextContent('Rs 100.01');
    fireEvent.click(screen.getByRole('button', { name: /Binding/ }));
    expect(screen.getByText('Selected category')).toBeTruthy();
  });

  it('offers comparison directly beside the date controls without a duplicate menu', () => {
    const change = vi.fn();
    const { rerender } = render(<OverviewPeriodControls period="custom" setPeriod={vi.fn()}
      currentDate="2026-12-03" setCurrentDate={vi.fn()} rangeStart="2026-12-01" setRangeStart={vi.fn()}
      rangeEnd="2026-12-03" setRangeEnd={vi.fn()} today="2026-12-03" comparison={false} onComparisonChange={change} />);
    expect(screen.getByRole('combobox', { name: 'Overview start date' })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Overview end date' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Compare periods' }));
    expect(change).toHaveBeenCalledWith(true);
    expect(screen.queryByRole('button', { name: 'Period options' })).toBeNull();
    rerender(<OverviewPeriodControls period="day" setPeriod={vi.fn()}
      currentDate="2026-12-03" setCurrentDate={vi.fn()} rangeStart="2026-12-01" setRangeStart={vi.fn()}
      rangeEnd="2026-12-03" setRangeEnd={vi.fn()} today="2026-12-03" comparison onComparisonChange={change} />);
    expect(screen.getByRole('button', { name: 'Compare periods' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Compare periods' }));
    expect(change).toHaveBeenLastCalledWith(false);
  });
});

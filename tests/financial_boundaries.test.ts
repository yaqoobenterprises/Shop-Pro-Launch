import { describe, expect, it } from 'vitest';
import { buildReportCategoryBreakdown, buildReportTrend, calculateReportTotals } from '../src/lib/reportAnalytics';
import { inventoryLineAmount } from '../src/lib/inventoryAmounts';
import { calculateNetProfitPaisa } from '../src/lib/money';
import type { Transaction } from '../src/types/ledger';
import { sumMinorUnits } from '../src/lib/checkedMoney';

const day = '2026-12-15';
const entry = (amount: number, type: Transaction['type'] = 'income', extra: Partial<Transaction> = {}): Transaction => ({
  id: 'entry', status: 'active', type, amount_paisa: amount, business_date: day, category_id: 'category', ...extra,
} as Transaction);
const aggregators = [calculateReportTotals, buildReportCategoryBreakdown, (rows: Transaction[]) => buildReportTrend(rows, day, day)];

describe('financial report boundary invariants', () => {
  it.each(aggregators)('excludes voided amounts and counts in every aggregation', aggregate => {
    const active = entry(101);
    expect(aggregate([active, entry(999, 'expense', { status: 'voided' })])).toEqual(aggregate([active]));
  });
  it.each([NaN, Infinity, -1, 0, 1.5, Number.MAX_SAFE_INTEGER + 1, '100' as unknown as number])('rejects invalid posted amount %s', amount => {
    for (const aggregate of aggregators) expect(() => aggregate([entry(amount)])).toThrow();
  });
  it.each(aggregators)('rejects overflowing totals before displaying rounded money', aggregate => {
    expect(() => aggregate([entry(Number.MAX_SAFE_INTEGER), entry(1)])).toThrow(/precision/);
  });
  it('keeps capital, drawings and adjustments outside operating result', () => {
    expect(calculateReportTotals([entry(1001), entry(201, 'expense'), entry(999, 'capital_in'),
      entry(400, 'withdrawal'), entry(50, 'adjustment', { adjustment_dir: 'out' })])).toMatchObject({
      income_paisa: 1001, expense_paisa: 201, net_profit_paisa: 800, capital_in_paisa: 999,
      withdrawal_paisa: 400, adjustment_out_paisa: 50, transaction_count: 5,
    });
    expect(() => calculateReportTotals([entry(50, 'adjustment')])).toThrow(/direction/);
  });
  it('validates net-result operands and exact supported differences', () => {
    expect(calculateNetProfitPaisa(101, 202)).toBe(-101);
    expect(() => calculateNetProfitPaisa(NaN, 1)).toThrow();
    expect(() => calculateNetProfitPaisa(Number.MAX_SAFE_INTEGER, -1)).toThrow(/precision/);
  });
  it('sums offsetting account balances without losing a minor unit in the intermediate sum', () => {
    expect(sumMinorUnits([Number.MAX_SAFE_INTEGER, 2, -Number.MAX_SAFE_INTEGER])).toBe(2);
    expect(() => sumMinorUnits([Number.MAX_SAFE_INTEGER, 1])).toThrow(/precision/);
    expect(() => sumMinorUnits([NaN])).toThrow();
  });
});

describe('inventory quantity × unit-price boundary', () => {
  it.each([NaN, Infinity, 1.5, -1, Number.MAX_SAFE_INTEGER])('returns invalid for unsupported price %s', price => {
    expect(inventoryLineAmount(10_000n, price)).toBeNull();
  });
  it('rejects negative quantities and preserves exact half-up minor-unit rounding', () => {
    expect(inventoryLineAmount(-1n, 100)).toBeNull();
    expect(inventoryLineAmount(15_000n, 101)).toBe(152);
    expect(inventoryLineAmount(4_999n, 1)).toBe(0);
    expect(inventoryLineAmount(5_000n, 1)).toBe(1);
  });
});

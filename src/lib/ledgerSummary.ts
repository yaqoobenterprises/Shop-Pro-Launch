import type { MonthlySummary, Transaction } from '../types/ledger';
import type { QueuedTransaction } from '../services/offlineQueue';
import { addMinorUnits, assertMinorUnits } from './checkedMoney';
import { calculateReportTotals } from './reportTotals';

/** Cloud totals are authoritative only when their shape and arithmetic agree. */
export function readMonthlySummary(value: unknown, year: number, month?: number): MonthlySummary {
  if (!value || typeof value !== 'object') throw new Error('Monthly summary could not be verified.');
  const row = value as Record<string, unknown>;
  const monthStart = `${year}-${String(row.month).padStart(2, '0')}-01`;
  if (row.year !== year || typeof row.month !== 'number' || !Number.isInteger(row.month) || row.month < 1 || row.month > 12 ||
      (month !== undefined && row.month !== month) || row.month_start !== monthStart) {
    throw new Error('Monthly summary period could not be verified.');
  }
  function amount(key: string, signed = false): number {
    const value = row[key];
    if (typeof value !== 'number') throw new Error('Monthly summary amount could not be verified.');
    assertMinorUnits(value);
    if (!signed && value < 0) throw new Error('Monthly summary amount could not be verified.');
    return value;
  }
  const summary: MonthlySummary = {
    year, month: row.month, month_start: monthStart,
    income_paisa: amount('income_paisa'), expense_paisa: amount('expense_paisa'),
    net_profit_paisa: amount('net_profit_paisa', true), capital_in_paisa: amount('capital_in_paisa'),
    withdrawal_paisa: amount('withdrawal_paisa'), adjustment_in_paisa: amount('adjustment_in_paisa'),
    adjustment_out_paisa: amount('adjustment_out_paisa'),
  };
  if (summary.net_profit_paisa !== addMinorUnits(summary.income_paisa, -summary.expense_paisa)) {
    throw new Error('Monthly summary operating result could not be verified.');
  }
  return summary;
}

/** Reuse the same checked Cash Book rules for retained device/demo work. */
export function summarizeQueuedMonth(year: number, month: number, transactions: readonly QueuedTransaction[]): MonthlySummary {
  const rows = transactions.map(transaction => {
    const type = transaction.type;
    if (type !== 'income' && type !== 'expense' && type !== 'capital_in' && type !== 'withdrawal' && type !== 'adjustment' && type !== 'asset_purchase') {
      throw new Error('Transaction type could not be verified.');
    }
    return { status: 'active' as const, type, amount_paisa: transaction.amountPaisa, adjustment_dir: transaction.adjustmentDir };
  }) satisfies Pick<Transaction, 'status' | 'type' | 'amount_paisa' | 'adjustment_dir'>[];
  const { transaction_count: _count, ...totals } = calculateReportTotals(rows);
  return { year, month, month_start: `${year}-${String(month).padStart(2, '0')}-01`, ...totals };
}

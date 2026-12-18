import type { calculateReportTotals } from './reportTotals';
import type { ReportCategoryBucket, ReportTrendBucket } from './reportAnalytics';

type Totals = ReturnType<typeof calculateReportTotals>;
const fields = ['income_paisa', 'expense_paisa', 'net_profit_paisa', 'capital_in_paisa', 'withdrawal_paisa',
  'adjustment_in_paisa', 'adjustment_out_paisa', 'transaction_count', 'credit_sales_paisa', 'customer_receipts_paisa', 'credit_bills_paisa', 'supplier_payments_paisa', 'loan_lent_paisa', 'loan_borrowed_paisa', 'asset_purchase_paisa'] as const;
const optional = new Set<string>(['credit_sales_paisa', 'customer_receipts_paisa', 'credit_bills_paisa', 'supplier_payments_paisa', 'loan_lent_paisa', 'loan_borrowed_paisa', 'asset_purchase_paisa']);
const mismatch = () => new Error('Report totals could not be reconciled. Refresh and try again.');
function integer(value: number, signed = false): bigint {
  if (!Number.isSafeInteger(value) || (!signed && value < 0)) throw mismatch();
  return BigInt(value);
}
function amount(totals: Totals, key: typeof fields[number]): bigint {
  return integer(optional.has(key) && totals[key] === undefined ? 0 : totals[key]!, key === 'net_profit_paisa');
}

/** Compare every financial field, including optional credit fields from older snapshots. */
export function assertReportTotals(actual: Totals, expected: Totals): void {
  for (const key of fields) if (amount(actual, key) !== amount(expected, key)) throw mismatch();
}

/** Validate independent server aggregates before filling absent zero trend buckets. */
export function assertReportBreakdowns(totals: Totals, trend: ReportTrendBucket[], categories: ReportCategoryBucket[], allowedKeys: Set<string>): void {
  for (const key of fields) amount(totals, key);
  if (amount(totals, 'net_profit_paisa') !== amount(totals, 'income_paisa') - amount(totals, 'expense_paisa') ||
      amount(totals, 'credit_sales_paisa') > amount(totals, 'income_paisa') || amount(totals, 'credit_bills_paisa') > amount(totals, 'expense_paisa')) throw mismatch();
  const trendSums = { income_paisa: 0n, expense_paisa: 0n, net_profit_paisa: 0n, transaction_count: 0n };
  const seen = new Set<string>();
  for (const point of trend) {
    if (!point || !allowedKeys.has(point.key) || seen.has(point.key)) throw mismatch();
    seen.add(point.key);
    for (const key of Object.keys(trendSums) as (keyof typeof trendSums)[]) {
      trendSums[key] += integer(point[key], key === 'net_profit_paisa');
    }
    if (BigInt(point.net_profit_paisa) !== BigInt(point.income_paisa) - BigInt(point.expense_paisa)) throw mismatch();
  }
  for (const key of Object.keys(trendSums) as (keyof typeof trendSums)[]) {
    if (trendSums[key] !== amount(totals, key)) throw mismatch();
  }
  const expected = new Map([
    ['income', amount(totals, 'income_paisa')], ['expense', amount(totals, 'expense_paisa')],
    ['capital_in', amount(totals, 'capital_in_paisa')], ['withdrawal', amount(totals, 'withdrawal_paisa')],
    ['adjustment', amount(totals, 'adjustment_in_paisa') + amount(totals, 'adjustment_out_paisa')],
    ['customer_receipt', amount(totals, 'customer_receipts_paisa')],
    ['supplier_payment', amount(totals, 'supplier_payments_paisa')],
    ['loan_lent', amount(totals, 'loan_lent_paisa')],
    ['loan_borrowed', amount(totals, 'loan_borrowed_paisa')],
    ['asset_purchase',amount(totals,'asset_purchase_paisa')],
  ]);
  let count = 0n, creditSales = 0n, creditBills = 0n;
  seen.clear();
  for (const category of categories) {
    // Existing reports retain legacy investment as a separate category. There
    // is no investment rollup field; never reclassify it as income or capital.
    const legacyInvestment = category && String(category.type) === 'investment';
    if (!category || typeof category.key !== 'string' || seen.has(category.key) || (!legacyInvestment && !expected.has(category.type))) throw mismatch();
    seen.add(category.key);
    const value = integer(category.total_paisa), entries = integer(category.entry_count);
    if (value === 0n || entries === 0n) throw mismatch();
    if (!legacyInvestment) expected.set(category.type, expected.get(category.type)! - value);
    count += entries;
    if (category.key === 'credit_sale:income') creditSales += value;
    if (category.key === 'credit_bill:expense') creditBills += value;
  }
  if ([...expected.values()].some(value => value !== 0n) || count !== amount(totals, 'transaction_count') ||
      creditSales !== amount(totals, 'credit_sales_paisa') || creditBills !== amount(totals, 'credit_bills_paisa')) throw mismatch();
}

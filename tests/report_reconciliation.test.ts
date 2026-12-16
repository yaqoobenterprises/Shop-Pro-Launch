import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadReportSnapshot, reportExportRows, summarizeReport, type ReportScope } from '../src/services/reportsV2Service';
import { readCashbookReport, readCashbookRows } from '../src/services/cashbookReadService';
import { buildReportsWorkbook } from '../src/components/reports/buildReportsWorkbook';
import type { Transaction } from '../src/types/ledger';

vi.mock('../src/services/cashbookReadService', () => ({
  readCashbookReport: vi.fn(), readCashbookRows: vi.fn(), verifyCashbookRevision: vi.fn(), MAX_DETAILED_ROWS: 100_000,
}));
const scope: ReportScope = { fromDate: '2026-12-01', toDate: '2026-12-02', type: 'all', accountId: 'all', categoryId: 'all' };
const row = (id: string, type: Transaction['type'], amount: number, extra: Partial<Transaction> = {}) => ({
  id, type, amount_paisa: amount, status: 'active', business_date: scope.fromDate, category_id: null,
  account_id: 'cash', device_entry_time: scope.fromDate + 'T10:00:00Z', ...extra,
} as Transaction);
const rows = [row('cash', 'income', 101), row('expense', 'expense', 202),
  row('sale', 'income', 500, { source_kind: 'credit_sale', account_id: '' }),
  row('receipt', 'customer_receipt', 200, { source_kind: 'customer_receipt' }),
  row('adjustment', 'adjustment', 10, { adjustment_dir: 'out' }), row('capital', 'capital_in', 999)];
const snapshot = () => ({ revision: '1', asOf: '2026-12-02T10:00:00Z', report: summarizeReport(rows, scope, 'day'), comparison: null });
afterEach(() => vi.resetAllMocks());
async function load(report = snapshot().report) {
  vi.mocked(readCashbookReport).mockResolvedValue({ ...snapshot(), report });
  return loadReportSnapshot(scope, 'day', null);
}

describe('independent report and export reconciliation', () => {
  it('accepts exact credit income and separate collections, signed result, empty days and empty reports', async () => {
    expect((await load()).report.totals).toMatchObject({ income_paisa: 601, expense_paisa: 202,
      net_profit_paisa: 399, credit_sales_paisa: 500, customer_receipts_paisa: 200 });
    expect((await load()).report.trend).toHaveLength(2);
    await expect(load(summarizeReport([], scope, 'day'))).resolves.toBeDefined();
    await expect(load(summarizeReport([rows[1]], scope, 'week'))).resolves.toBeDefined();
  });
  it.each(['income_paisa', 'net_profit_paisa', 'credit_sales_paisa', 'customer_receipts_paisa', 'transaction_count'] as const)(
    'rejects same-count detail whose %s differs from the summary', async key => {
      vi.mocked(readCashbookRows).mockResolvedValue(rows);
      const saved = snapshot();
      saved.report.totals[key] = (saved.report.totals[key] ?? 0) + 1;
      await expect(reportExportRows(scope, saved, false)).rejects.toThrow(/reconcil|changed/i);
    });
  it('preserves a legacy investment category without reclassifying it as income or capital', async () => {
    const report = summarizeReport([], scope, 'day');
    report.totals.transaction_count = 1;
    report.trend[0].transaction_count = 1;
    report.categories = [{ key:'uncategorised:investment',type:'investment' as Transaction['type'],
      category_id:null,category_name:'Uncategorised',total_paisa:123,entry_count:1 }];
    expect((await load(report)).report.totals).toMatchObject({ income_paisa:0,capital_in_paisa:0,transaction_count:1 });
  });
  it.each(['trend amount', 'trend net', 'trend count', 'duplicate trend', 'outside trend', 'category amount', 'category count', 'duplicate category', 'negative total'])(
    'rejects an inconsistent %s before display', async defect => {
      const report = snapshot().report;
      if (defect === 'trend amount') report.trend[0].income_paisa++;
      if (defect === 'trend net') report.trend[0].net_profit_paisa++;
      if (defect === 'trend count') report.trend[0].transaction_count++;
      if (defect === 'duplicate trend') report.trend.push({ ...report.trend[0] });
      if (defect === 'outside trend') report.trend[0].key = '2026-11-30';
      if (defect === 'category amount') report.categories[0].total_paisa++;
      if (defect === 'category count') report.categories[0].entry_count++;
      if (defect === 'duplicate category') report.categories.push({ ...report.categories[0] });
      if (defect === 'negative total') report.totals.income_paisa = -1;
      await expect(load(report)).rejects.toThrow(/reconcil/i);
    });
  it('reconciles detail and workbook money without counting customer payments as income', async () => {
    const saved = snapshot();
    vi.mocked(readCashbookRows).mockResolvedValue(rows);
    const records = await reportExportRows(scope, saved, false);
    const workbook = buildReportsWorkbook({ transactions: records, categories: [], ...scope,
      trend: saved.report.trend, grouping: 'day', totals: saved.report.totals });
    const metric = (name: string) => workbook.sheets[0].rows.find(row => row.values[0] === name)?.values[1];
    expect(metric('Income')).toBe(6.01);
    expect(metric('Customer payments / advances')).toBe(2);
    expect(metric('Cash Book net result')).toBe(3.99);
    expect(workbook.sheets[1].rows.find(row => row.values[10] === 'sale')?.values[7]).toBe(0);
    expect(workbook.sheets[1].rows.find(row => row.values[10] === 'receipt')?.values[7]).toBe(2);
  });
});

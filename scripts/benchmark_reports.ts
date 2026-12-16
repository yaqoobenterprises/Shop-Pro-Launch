import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync, strFromU8 } from 'fflate';
import { calculateReportTotals } from '../src/lib/reportTotals';
import { buildReportsWorkbook } from '../src/components/reports/buildReportsWorkbook';
import { buildPremiumXlsx } from '../src/lib/premiumXlsx';
import type { Transaction } from '../src/types/ledger';

/** Synthetic capacity/reconciliation check. No network, database or business data. */
export function benchmarkReports(activeCount = 10_000) {
  assert.ok(activeCount > 0 && activeCount <= 100_000 && activeCount % 10 === 0);
  const started = performance.now(), cycles = activeCount / 10;
  const pattern: Partial<Transaction>[] = [
    { type:'income',amount_paisa:100,source_kind:'credit_sale',account_id:'' },
    { type:'expense',amount_paisa:40 }, { type:'capital_in',amount_paisa:200 },
    { type:'withdrawal',amount_paisa:50 }, { type:'adjustment',amount_paisa:7,adjustment_dir:'in' },
    { type:'adjustment',amount_paisa:3,adjustment_dir:'out' },
    { type:'customer_receipt',amount_paisa:60,source_kind:'customer_receipt' },
    { type:'income',amount_paisa:20 }, { type:'expense',amount_paisa:10 }, { type:'income',amount_paisa:5 },
  ];
  const rows = Array.from({ length:activeCount }, (_,i) => ({
    id:`synthetic-${i}`,status:'active',business_date:'2026-12-01',device_entry_time:'2026-12-01T10:00:00Z',
    account_id:'synthetic-cash',category_id:null,note:i===0?'=HYPERLINK("https://invalid.example")':'',...pattern[i%10],
  } as Transaction));
  const voided = { ...rows[0],id:'synthetic-void',status:'voided',amount_paisa:999999 } as Transaction;
  const totals = calculateReportTotals([...rows,voided]);
  assert.deepEqual(totals, { income_paisa:125*cycles,expense_paisa:50*cycles,net_profit_paisa:75*cycles,
    capital_in_paisa:200*cycles,withdrawal_paisa:50*cycles,adjustment_in_paisa:7*cycles,adjustment_out_paisa:3*cycles,
    transaction_count:activeCount,credit_sales_paisa:100*cycles,customer_receipts_paisa:60*cycles });
  const workbook = buildReportsWorkbook({ transactions:rows,categories:[],fromDate:'2026-12-01',toDate:'2026-12-01',
    type:'all',categoryId:'all',grouping:'day',trend:[],totals });
  assert.equal(workbook.sheets[1].rows.length, activeCount);
  const metric = (name:string) => workbook.sheets[0].rows.find(row=>row.values[0]===name)?.values[1];
  assert.equal(metric('Income'),125*cycles/100);
  assert.equal(metric('Customer payments / advances'),60*cycles/100);
  assert.equal(metric('Cash Book net result'),75*cycles/100);
  const bytes = buildPremiumXlsx(workbook.sheets), files = unzipSync(bytes);
  const details = strFromU8(files['xl/worksheets/sheet2.xml']);
  assert.equal((details.match(/synthetic-\d+</g)||[]).length, activeCount);
  assert.ok(details.includes('HYPERLINK'));
  assert.ok(!details.includes('<f>'), 'User text must not become executable spreadsheet formulas.');
  return { activeRows:activeCount,elapsedMs:Math.round(performance.now()-started),compressedBytes:bytes.length,
    peakProcessRssBytes:process.resourceUsage().maxRSS*1024,result:'SYNTHETIC_REPORT_RECONCILED' };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) console.log(JSON.stringify(benchmarkReports(Number(process.argv[2] || 100_000))));

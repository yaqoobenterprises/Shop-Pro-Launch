import { loadPeriodAnalytics } from './periodAnalyticsService';
import type { MonthlySummary } from '../types/ledger';
import type { LedgerReadOptions } from './ledgerReadPolicy';
export async function getMonthlyLedgerSummary(year: number, month: number, _options: LedgerReadOptions = {}): Promise<MonthlySummary | null> {
 const start = `${year}-${String(month).padStart(2,'0')}-01`;
 const end = new Date(Date.UTC(year,month,0)).toISOString().slice(0,10);
 const { totals } = await loadPeriodAnalytics({startDate:start,endDate:end});
 return { ...totals, month_start:start, year, month };
}
export async function getYearlyLedgerSummary(year: number, options: LedgerReadOptions = {}): Promise<MonthlySummary[]> {
 const rows: MonthlySummary[] = [];
 for(let month=1;month<=12;month++) {
   const row=await getMonthlyLedgerSummary(year,month,options); if(row) rows.push(row);
 }
 return rows;
}

import { describe, expect, it, vi, afterEach } from "vitest";
import { periodRange,previousRange,validRange } from "../src/lib/reportPeriods";
import { summarizeReport,loadReportRecords,assertSameRecords,type ReportScope } from "../src/services/reportsV2Service";
import { ledgerService } from "../src/services/ledgerService";
import { buildReportsWorkbook } from "../src/components/reports/buildReportsWorkbook";
import type { Transaction } from "../src/types/ledger";
const scope:ReportScope={fromDate:"2026-12-01",toDate:"2026-12-14",type:"all",categoryId:"all",accountId:"cash"};
const record=(id:string,type:Transaction["type"],amount:number,day="2026-12-01"):Transaction=>({id,type,amount_paisa:amount,category_id:type==="income"?"printing":type==="expense"?"paper":null,category_name:type==="income"?"Printing":"Paper",account_id:"cash",account_name:"Cash",status:"active",business_date:day,device_entry_time:day+"T10:00:00Z",created_at:day+"T10:00:00Z",updated_at:day+"T10:00:00Z",raw_text:id,note:null,idempotency_key:id,created_by:"owner",created_by_name:"Owner"});
const records=[record("1","income",10050),record("2","expense",3000),record("3","capital_in",50000)];
afterEach(()=>vi.restoreAllMocks());
describe("Reports 2.0 date ranges",()=>{
  it("supports leap months, past years, current quarters and Monday weeks",()=>{
    expect(periodRange("month","2024-02-12","2026-12-14")).toEqual({fromDate:"2024-02-01",toDate:"2024-02-29"});
    expect(periodRange("year","2025-06-01","2026-12-14")).toEqual({fromDate:"2025-01-01",toDate:"2025-12-31"});
    expect(periodRange("quarter","2026-12-14","2026-12-14")).toEqual({fromDate:"2026-10-01",toDate:"2026-12-14"});
    expect(periodRange("week","2026-12-14","2026-12-14")).toEqual({fromDate:"2026-12-14",toDate:"2026-12-14"});
    expect(periodRange("day","2026-12-14","2026-12-14")).toEqual({fromDate:"2026-12-14",toDate:"2026-12-14"});
    expect(periodRange("all","2026-12-14","2026-12-14").fromDate).toBe("");
    expect(validRange({fromDate:"2026-02-30",toDate:"2026-03-01"},"2026-12-14")).toBe(false);
  });
  it("compares equivalent elapsed periods and complete prior calendar months",()=>{
    expect(previousRange("month",scope)).toEqual({fromDate:"2026-11-01",toDate:"2026-11-14"});
    expect(previousRange("month",{fromDate:"2026-02-01",toDate:"2026-02-28"})).toEqual({fromDate:"2026-01-01",toDate:"2026-01-31"});
    expect(previousRange("week",{fromDate:"2026-12-14",toDate:"2026-12-14"})).toEqual({fromDate:"2026-12-07",toDate:"2026-12-07"});
    expect(previousRange("all",scope)).toBeNull();
  });
});
describe("Reports 2.0 financial scope",()=>{
  it("uses authorized full pagination and passes account/category/status filters",async()=>{
    const read=vi.spyOn(ledgerService,"getAllFilteredTransactions").mockResolvedValue(records);
    expect(await loadReportRecords(scope)).toEqual(records);
    expect(read).toHaveBeenCalledWith(expect.objectContaining({accountId:"cash",categoryId:"all",status:"active"}),expect.objectContaining({requireCloudSource:true}));
    read.mockResolvedValue([{...records[0],account_id:"other"}]);
    await expect(loadReportRecords(scope)).rejects.toThrow("inconsistent records");
    read.mockResolvedValue([{...records[0],status:"voided"}]);
    await expect(loadReportRecords(scope)).rejects.toThrow("inconsistent records");
  });
  it("preserves paisa, excludes capital from net, and reconciles trend and category totals",()=>{
    const result=summarizeReport(records,scope,"week");
    expect(result.totals).toMatchObject({income_paisa:10050,expense_paisa:3000,net_profit_paisa:7050,capital_in_paisa:50000});
    expect(result.trend.reduce((s,r)=>s+r.net_profit_paisa,0)).toBe(7050);
    expect(result.categories.filter(r=>r.type==="income").reduce((s,r)=>s+r.total_paisa,0)).toBe(10050);
    expect(summarizeReport(records,{...scope,fromDate:""},"auto").range.fromDate).toBe("2026-12-01");
  });
  it("blocks exports for changed records even when aggregate amounts are unchanged",()=>{
    expect(()=>assertSameRecords(records,[...records].reverse())).not.toThrow();
    expect(()=>assertSameRecords(records,[{...records[0],category_name:"Different"},...records.slice(1)])).toThrow("Report changed");
  });
  it("exports complete and summary workbooks with matching filters and totals",()=>{
    const report=summarizeReport(records,scope,"day");
    const input={transactions:records,categories:[],...report.range,type:scope.type,categoryId:scope.categoryId,trend:report.trend,grouping:report.grouping,accountLabel:"Cash"};
    const workbook=buildReportsWorkbook(input);
    expect(workbook.sheets).toHaveLength(4);
    expect(workbook.sheets[0].metadata).toContain("Account: Cash");
    expect(workbook.sheets[0].rows.find(r=>r.values[0]==="Cash Book net result")?.values[1]).toBe(70.5);
    expect(workbook.sheets[1].rows).toHaveLength(3);
    expect(buildReportsWorkbook({...input,summaryOnly:true}).sheets).toHaveLength(1);
  });
});

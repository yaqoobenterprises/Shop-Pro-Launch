import { useMemo,useState } from "react";
import { useDrilldown } from "../../context/DrilldownContext";
import { WorkspacePageHeader } from "../layout/WorkspacePageHeader";
import { getKarachiBusinessDate,formatDisplayDate } from "../../lib/dates";
import { periodRange,previousRange,type ReportPeriod } from "../../lib/reportPeriods";
import { summarizeReport,type ReportGrouping,type ReportScope } from "../../services/reportsV2Service";
import { calculateReportTotals } from "../../lib/reportAnalytics";
import { CashFlowChart } from "../charts/CashFlowChart";
import { LoadingShape } from "../common/LoadingShape";
import { ReportSummary } from "./ReportSummary";
import { ReportBreakdowns } from "./ReportBreakdowns";
import { ReportsToolbar } from "./ReportsToolbar";
import { ReportsExport } from "./ReportsExport";
import { useReportsV2 } from "./useReportsV2";
import "./reports-workspace.css";
export function LedgerReportsView(){
  const today=getKarachiBusinessDate(),drilldown=useDrilldown()?.request,initial=drilldown?.view==="reports"?drilldown:null;
  const [scope,setScope]=useState<ReportScope>(()=>({...periodRange("month",today,today),...(initial?.fromDate?{fromDate:initial.fromDate}:{}),...(initial?.toDate?{toDate:initial.toDate}:{}),type:initial?.type||"all",categoryId:"all",accountId:initial?.accountId||"all"}));
  const [period,setPeriod]=useState<ReportPeriod>(initial?.fromDate||initial?.toDate?"custom":"month");
  const [grouping,setGrouping]=useState<ReportGrouping>("auto");
  const [compare,setCompare]=useState(false);
  const previous=useMemo(()=>{const r=compare?previousRange(period,scope):null;return r?{...scope,...r}:null;},[compare,period,scope]);
  const data=useReportsV2(scope,previous);
  const report=useMemo(()=>{try{return data.records?summarizeReport(data.records,scope,grouping):null;}catch{return null;}},[data.records,scope,grouping]);
  const comparison=useMemo(()=>{try{return previous&&data.previousRecords?summarizeReport(data.previousRecords,previous,"auto"):null;}catch{return null;}},[previous,data.previousRecords]);
  const unavailable=Boolean(data.error)||(data.records!==null&&!report);
  const loading=!report&&!unavailable;
  const range=report?formatDisplayDate(report.range.fromDate)+" – "+formatDisplayDate(report.range.toDate):"Selected period";
  return <div className="sp-workspace-page reports-page reports-modern reports-v2">
    <WorkspacePageHeader view="reports" actions={<ReportsExport scope={scope} grouping={grouping} records={data.records} disabled={data.loading||unavailable} categories={data.categories} accounts={data.accounts}/>}/>
    <ReportsToolbar scope={scope} period={period} today={today} accounts={data.accounts} categories={data.categories} grouping={grouping} compare={compare} onScope={setScope} onPeriod={setPeriod} onGrouping={setGrouping} onCompare={setCompare}/>
    {data.metadataError&&<div role="alert">{data.metadataError} <button type="button" onClick={()=>void data.reloadMetadata()}>Retry</button></div>}
    {unavailable&&<div role="alert" className="reports-modern__error">{data.error||"Report amounts unavailable."} <button type="button" onClick={()=>void data.reload()}>Retry</button></div>}
    {data.loading&&report&&<span role="status" className="sr-only">Updating previously loaded report.</span>}
    {compare&&previous&&<p className="r2-muted">{data.comparisonError||("Compared with "+formatDisplayDate(previous.fromDate)+" – "+formatDisplayDate(previous.toDate)+(comparison?"":" · Loading"))}</p>}
    <ReportSummary totals={report?.totals||calculateReportTotals([])} loading={loading} unavailable={unavailable} previous={comparison?.totals}/>
    <section className="r2-panel report-trend-card"><div className="r2-chart-head"><h2>Income &amp; expenses</h2>{report&&<span className="r2-muted">{report.grouping==="day"?"Daily":report.grouping==="week"?"Weekly":"Monthly"}</span>}</div>
      {loading?<LoadingShape kind="chart" label="Loading chart…"/>:unavailable?<p>Chart unavailable.</p>:report&&<CashFlowChart minimal rows={report.trend} range={range} animateEntrance/>}
    </section>
    <ReportBreakdowns rows={report?.categories||[]} loading={loading} error={unavailable}/>
  </div>;
}

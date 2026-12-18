import { ReferenceControlsContext } from "../common/referenceControls";
import "../../design-system/reference-workspaces.css";
import { useBusinessDate } from "../../hooks/useBusinessDate";
import { useMemo,useState } from "react";
import { useDrilldown } from "../../context/DrilldownContext";
import { WorkspacePageHeader } from "../layout/WorkspacePageHeader";
import { WorkspaceToolbar } from "../layout/WorkspaceChrome";
import { formatKarachiTime,formatDisplayDate } from "../../lib/dates";
import { periodRange,previousRange,type ReportPeriod } from "../../lib/reportPeriods";
import { type ReportGrouping,type ReportScope } from "../../services/reportsV2Service";
import { calculateReportTotals } from "../../lib/reportAnalytics";
import { Select } from "../common/Select";
import { CashFlowChart } from "../charts/CashFlowChart";
import { LoadingShape } from "../common/LoadingShape";
import { ReportSummary } from "./ReportSummary";
import { ReportBreakdowns } from "./ReportBreakdowns";
import { ReportsToolbar } from "./ReportsToolbar";
import { ReportsExport } from "./ReportsExport";
import { useReportsV2 } from "./useReportsV2";
import { CurrentObligations } from "./CurrentObligations";
import { ManagementStatements } from "./ManagementStatements";
import "./reports-workspace.css";
export function LedgerReportsView(){
  const today=useBusinessDate(),drilldown=useDrilldown()?.request,initial=drilldown?.view==="reports"?drilldown:null;
  const [selectedScope,setScope]=useState<ReportScope>(()=>({...periodRange("month",today,today),...(initial?.fromDate?{fromDate:initial.fromDate}:{}),...(initial?.toDate?{toDate:initial.toDate}:{}),type:initial?.type||"all",categoryId:"all",accountId:initial?.accountId||"all"}));
  const [period,setPeriod]=useState<ReportPeriod>(initial?.fromDate||initial?.toDate?"custom":"month");
  const [followToday,setFollowToday]=useState(true);
  const scope=useMemo(()=>period==="custom"||!followToday?selectedScope:{...selectedScope,...periodRange(period,today,today)},[period,followToday,selectedScope,today]);
  const [grouping,setGrouping]=useState<ReportGrouping>("auto");
  const [compare,setCompare]=useState(false);
  const previous=useMemo(()=>{const r=compare?previousRange(period,scope):null;return r?{...scope,...r}:null;},[compare,period,scope]);
  const data=useReportsV2(scope,grouping,previous);
  const report=data.snapshot?.report;
  const comparison=data.snapshot?.comparison;
  const unavailable=Boolean(data.error);
  const loading=!report&&!unavailable;
  const range=report?formatDisplayDate(report.range.fromDate)+" – "+formatDisplayDate(report.range.toDate):"Selected period";
  return <ReferenceControlsContext.Provider value={true}><div className="sp-workspace-page reports-page reports-modern reports-v2 reference-reports">
    <WorkspacePageHeader view="reports" actions={<ReportsExport scope={scope} grouping={grouping} snapshot={data.snapshot} disabled={data.loading||unavailable} categories={data.categories} accounts={data.accounts}/>}/>
    <WorkspaceToolbar className="reference-reports"><ReportsToolbar scope={scope} period={period} today={today} accounts={data.accounts} categories={data.categories} compare={compare} onScope={next=>{setScope(next);setFollowToday(next.toDate===today);}} onPeriod={setPeriod} onCompare={setCompare}/></WorkspaceToolbar>
    {data.metadataError&&<div><span className="sr-only" role="alert">{data.metadataError}</span><button type="button" aria-label="Retry report filters" onClick={()=>void data.reloadMetadata()}>Retry</button></div>}
    {unavailable&&<div className="reports-modern__error"><span className="sr-only" role="alert">{data.error||"Report amounts unavailable."}</span><button type="button" aria-label="Retry report" onClick={()=>void data.reload()}>Retry</button></div>}
    {data.snapshot&&data.snapshot.revision!==null&&<p role="status" className="sr-only">{data.loading ? "Updating · Last verified report shown" :
      "Verified at " + formatKarachiTime(data.snapshot.asOf)}</p>}
    {compare&&previous&&<p className={comparison ? "sr-only" : "r2-muted"}>Compared with {formatDisplayDate(previous.fromDate)} – {formatDisplayDate(previous.toDate)}{comparison?"":unavailable?" · Unavailable":" · Loading"}</p>}
    <ReportSummary totals={report?.totals||calculateReportTotals([])} loading={loading} unavailable={unavailable} previous={comparison?.totals}/>
    <CurrentObligations />
    <ManagementStatements from={scope.fromDate || "0001-01-01"} to={scope.toDate}/>
    <div className="r2-analysis">
    <section className="r2-panel report-trend-card"><div className="r2-chart-head"><h2>Income &amp; expenses</h2>
        <Select aria-label="Chart grouping" value={grouping} onChange={event=>setGrouping(event.target.value as ReportGrouping)}>
          <option value="auto">Auto{report ? " · " + (report.grouping==="day"?"Daily":report.grouping==="week"?"Weekly":"Monthly") : ""}</option>
          <option value="day">Daily</option><option value="week">Weekly</option><option value="month">Monthly</option>
        </Select>
      </div>
      {loading?<LoadingShape kind="chart" label="Loading chart…"/>:unavailable?<p aria-label="Chart unavailable">—</p>:report&&<CashFlowChart minimal rows={report.trend} range={range} animateEntrance referenceStyle/>}
    </section>
    <ReportBreakdowns rows={report?.categories||[]} loading={loading} error={unavailable}/>
    </div>
  </div></ReferenceControlsContext.Provider>;
}

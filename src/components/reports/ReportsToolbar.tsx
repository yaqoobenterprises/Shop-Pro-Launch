import { useState } from "react";
import { formatDisplayDate } from "../../lib/dates";
import { CalendarDays, ChevronDown, SlidersHorizontal } from "lucide-react";
import { Select } from "../common/Select";
import { DatePicker } from "../common/DatePicker";
import { periodRange,validRange,type ReportPeriod } from "../../lib/reportPeriods";
import type { ReportScope } from "../../services/reportsV2Service";
import type { Category,LedgerAccount } from "../../types/ledger";
const periods:ReportPeriod[]=["day","week","month","quarter","year","custom","all"];
const months=["January","February","March","April","May","June","July","August","September","October","November","December"];
export function ReportsToolbar({scope,period,today,accounts,categories,compare,onScope,onPeriod,onCompare}:{scope:ReportScope;period:ReportPeriod;today:string;accounts:LedgerAccount[];categories:Category[];compare:boolean;onScope:(s:ReportScope)=>void;onPeriod:(p:ReportPeriod)=>void;onCompare:(v:boolean)=>void}) {
  const [anchor,setAnchor]=useState(scope.toDate||today);
  const [custom,setCustom]=useState({fromDate:scope.fromDate||today,toDate:scope.toDate});
  const [datesOpen,setDatesOpen]=useState(false);
  const [open,setOpen]=useState(false);
  const [error,setError]=useState("");
  const year=Number(anchor.slice(0,4)),month=Number(anchor.slice(5,7));
  const choose=(p:ReportPeriod,a=anchor)=>{
    const next=periodRange(p,a>today?today:a,today);
    onPeriod(p);setError("");
    if(p==="all"){onCompare(false);onScope({...scope,...next});}
    else if(p==="custom"){const r={fromDate:scope.fromDate||today,toDate:scope.toDate};setCustom(r);if(!scope.fromDate)onScope({...scope,...r});}
    else {setAnchor(a>today?today:a);onScope({...scope,...next});}
  };
  const changeYear=(y:number)=>choose(period,`${y}-${String(month).padStart(2,"0")}-01`);
  const changeMonth=(m:number)=>choose(period,`${year}-${String(m).padStart(2,"0")}-01`);
  const dateLabel = scope.fromDate
    ? scope.fromDate === scope.toDate ? formatDisplayDate(scope.toDate) : formatDisplayDate(scope.fromDate) + " – " + formatDisplayDate(scope.toDate)
    : "All time through " + formatDisplayDate(scope.toDate);
  const filterCount = [scope.type, scope.accountId, scope.categoryId].filter(value => value !== "all").length;
  const applied = [
    scope.accountId !== "all" && (accounts.find(a=>a.id===scope.accountId)?.name || "Selected account"),
    scope.categoryId !== "all" && (categories.find(c=>c.id===scope.categoryId)?.name || "Selected category"),
    scope.type !== "all" && scope.type.replaceAll("_"," "),
  ].filter(Boolean).join(" · ");
  return <section className="r2-toolbar" aria-label="Report filters">
    <button type="button" className="r2-dates-toggle" aria-expanded={datesOpen} aria-controls="r2-dates"
      onClick={()=>setDatesOpen(value=>!value)}><CalendarDays size={16}/>{dateLabel}<ChevronDown size={16}/></button>
    <div className="r2-controls r2-dates" id="r2-dates" data-expanded={datesOpen}>
      <Select aria-label="Reporting period" value={period} onChange={e=>choose(e.target.value as ReportPeriod)}>{periods.map(p=><option key={p} value={p}>{p==="all"?"All time":p[0].toUpperCase()+p.slice(1)}</option>)}</Select>
      {(period==="day"||period==="week")&&<DatePicker ariaLabel={period==="day"?"Report date":"Week containing date"} value={anchor} max={today} onChange={a=>choose(period,a)}/>}
      {["month","quarter","year"].includes(period)&&<Select aria-label="Year" value={String(year)} searchable onChange={e=>changeYear(Number(e.target.value))}>{Array.from({length:Number(today.slice(0,4))-1900+1},(_,i)=>Number(today.slice(0,4))-i).map(y=><option key={y} value={y}>{y}</option>)}</Select>}
      {period==="month"&&<Select aria-label="Month" value={String(month)} onChange={e=>changeMonth(Number(e.target.value))}>{months.map((m,i)=><option key={m} value={i+1} disabled={year===Number(today.slice(0,4))&&i+1>Number(today.slice(5,7))}>{m}</option>)}</Select>}
      {period==="quarter"&&<Select aria-label="Quarter" value={String(Math.ceil(month/3))} onChange={e=>changeMonth((Number(e.target.value)-1)*3+1)}>{[1,2,3,4].map(q=><option key={q} value={q} disabled={year===Number(today.slice(0,4))&&q>Math.ceil(Number(today.slice(5,7))/3)}>Q{q}</option>)}</Select>}
      {period==="custom"&&<form className="r2-custom" onSubmit={e=>{e.preventDefault();if(!validRange(custom,today)){setError("Choose a valid date range.");return;}setError("");onScope({...scope,...custom});}}>
        <DatePicker ariaLabel="From date" value={custom.fromDate} max={custom.toDate||today} onChange={fromDate=>setCustom(c=>({...c,fromDate}))}/>
        <DatePicker ariaLabel="To date" value={custom.toDate} min={custom.fromDate} max={today} onChange={toDate=>setCustom(c=>({...c,toDate}))}/>
        <button className="button button-secondary">Apply</button>
      </form>}
    </div>
    <div className="r2-controls r2-filter-buttons">
      <button type="button" className="button button-secondary" aria-expanded={open} aria-controls="r2-reference-filters" onClick={()=>setOpen(!open)}><SlidersHorizontal size={16}/>Filters{filterCount>0&&<b className="reference-filter-count">{filterCount}</b>}</button>
      <label className="r2-compare"><input type="checkbox" checked={compare} disabled={period==="all"||!scope.fromDate} onChange={e=>onCompare(e.target.checked)}/><span className="reference-switch-track" aria-hidden="true"/>Compare</label>
    </div>
    <div className="reference-filter-collapse" id="r2-reference-filters" data-open={open} inert={!open} aria-hidden={!open}><div><div className="r2-controls r2-filters">
      <Select aria-label="Entry type" value={scope.type} onChange={e=>onScope({...scope,type:e.target.value as ReportScope["type"],categoryId:"all"})}>{[["all","All types"],["customer_receipt","Customer payments / advances"],["supplier_payment","Payable payments / advances"],["loan_lent","Cash lent"],["loan_borrowed","Cash borrowed"],["income","Income"],["expense","Expenses"],["capital_in","Capital introduced"],["withdrawal","Owner withdrawals"],["adjustment","Adjustments"]].map(([v,l])=><option key={v} value={v}>{l}</option>)}</Select>
      <Select aria-label="Account" searchable value={scope.accountId} onChange={e=>onScope({...scope,accountId:e.target.value})}><option value="all">All accounts</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.name}{a.is_active?"":" (Archived)"}</option>)}</Select>
      <Select aria-label="Category" searchable value={scope.categoryId} disabled={scope.type!=="all"&&scope.type!=="income"&&scope.type!=="expense"} onChange={e=>onScope({...scope,categoryId:e.target.value})}><option value="all">All categories</option>{categories.filter(c=>scope.type==="all"||c.kind===scope.type).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</Select>
      <button className="button button-secondary" type="button" onClick={()=>onScope({...scope,type:"all",categoryId:"all",accountId:"all"})}>Reset filters</button>
    </div></div></div>
    {error&&<p role="alert">{error}</p>}
    <span className="sr-only">Selected reporting period: {dateLabel}</span>
    {applied && <div className="r2-range"><strong>{applied}</strong></div>}
  </section>;
}

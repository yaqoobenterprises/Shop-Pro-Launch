export type ReportPeriod = "day" | "week" | "month" | "quarter" | "year" | "custom" | "all";
export type DateRange = { fromDate: string; toDate: string };
const date = (s: string) => new Date(s + "T00:00:00Z");
const iso = (d: Date) => d.toISOString().slice(0,10);
const make = (y: number,m: number,d: number) => iso(new Date(Date.UTC(y,m,d)));
export const shiftDays = (s:string,days:number) => { const d=date(s); d.setUTCDate(d.getUTCDate()+days); return iso(d); };
export const daysInRange = (r:DateRange) => Math.round((date(r.toDate).getTime()-date(r.fromDate).getTime())/86400000)+1;
export function validRange(r:DateRange,today:string) {
  const valid = (s:string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(date(s).getTime()) && iso(date(s))===s;
  return valid(r.fromDate) && valid(r.toDate) && r.fromDate<=r.toDate && r.toDate<=today;
}
export function periodRange(period:ReportPeriod,anchor:string,today:string):DateRange {
  const d=date(anchor), y=d.getUTCFullYear(), m=d.getUTCMonth();
  let fromDate=anchor,toDate=anchor;
  if(period==="all") return {fromDate:"",toDate:today};
  if(period==="week"){fromDate=shiftDays(anchor,-((d.getUTCDay()+6)%7));toDate=shiftDays(fromDate,6);}
  if(period==="month"){fromDate=make(y,m,1);toDate=make(y,m+1,0);}
  if(period==="quarter"){const q=Math.floor(m/3)*3;fromDate=make(y,q,1);toDate=make(y,q+3,0);}
  if(period==="year"){fromDate=make(y,0,1);toDate=make(y,12,0);}
  return {fromDate,toDate:toDate>today?today:toDate};
}
export function previousRange(period:ReportPeriod,r:DateRange):DateRange|null {
  if(period==="all" || !r.fromDate) return null;
  const days=daysInRange(r);
  if(period==="week")return {fromDate:shiftDays(r.fromDate,-7),toDate:shiftDays(r.toDate,-7)};
  if(period==="month"||period==="quarter"||period==="year"){
    const d=date(r.fromDate), months=period==="month"?1:period==="quarter"?3:12;
    const start=make(d.getUTCFullYear(),d.getUTCMonth()-months,1);
    const end=shiftDays(r.fromDate,-1);
    const fullCurrentEnd=make(d.getUTCFullYear(),d.getUTCMonth()+months,0);
    if(r.toDate===fullCurrentEnd)return {fromDate:start,toDate:end};
    const elapsedEnd=shiftDays(start,days-1);
    return {fromDate:start,toDate:elapsedEnd<end?elapsedEnd:end};
  }
  return {fromDate:shiftDays(r.fromDate,-days),toDate:shiftDays(r.fromDate,-1)};
}

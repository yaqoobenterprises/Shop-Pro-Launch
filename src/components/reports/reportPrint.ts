import type { ReportsWorkbookInput } from "./buildReportsWorkbook";
import { buildReportsWorkbook } from "./buildReportsWorkbook";
/** Isolated printable document; all user-provided values are text nodes. */
export function printReport(target:Window,input:ReportsWorkbookInput) {
  const doc=target.document;
  doc.title="Shop Pro — "+input.fromDate+" to "+input.toDate;
  const style=doc.createElement("style");
  style.textContent="@page{size:A4;margin:14mm}*{box-sizing:border-box}body{font:11px system-ui,sans-serif;color:#173528;margin:0}h1{font-size:23px;margin:0 0 8px}h2{font-size:16px;margin:20px 0 6px}p{margin:4px 0 12px}table{border-collapse:collapse;width:100%;table-layout:auto;margin-bottom:16px}thead{display:table-header-group}th,td{padding:7px 5px;text-align:left;border-bottom:1px solid #dce4df;overflow-wrap:anywhere}th{background:#e8f0eb;font-weight:650}tr{break-inside:avoid}.numeric{text-align:right;font-variant-numeric:tabular-nums}.total{font-weight:700}section{break-inside:auto}@media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}}";
  doc.head.replaceChildren(style);
  const root=doc.createElement("main");doc.body.replaceChildren(root);
  const heading=doc.createElement("h1");heading.textContent=(input.business?.name||"Shop Pro")+" | Financial report";root.append(heading);
  const workbook=buildReportsWorkbook(input);
  for(const sheet of workbook.sheets){
    const section=doc.createElement("section");const h=doc.createElement("h2");h.textContent=sheet.name;section.append(h);
    const p=doc.createElement("p");p.textContent=[sheet.subtitle,sheet.metadata].filter(Boolean).join(" · ");section.append(p);
    const table=doc.createElement("table"),head=table.createTHead().insertRow(),body=table.createTBody();
    // Keep the print register compact; the Excel workbook retains all audit columns.
    const indices=sheet.name==="Transactions"?[0,2,3,4,5,7,8]:sheet.columns.map((_,i)=>i);
    indices.forEach(i=>{const th=doc.createElement("th");th.textContent=sheet.columns[i].header;head.append(th);});
    sheet.rows.forEach(row=>{const tr=body.insertRow();if(row.kind==="total")tr.className="total";indices.forEach(i=>{const cell=tr.insertCell();const value=row.values[i];const kind=sheet.columns[i].kind;cell.textContent=value==null?"":typeof value==="number"&&kind==="money"?value.toLocaleString("en-PK",{minimumFractionDigits:2,maximumFractionDigits:2}):String(value);if(kind==="money"||kind==="number")cell.className="numeric";});});
    section.append(table);root.append(section);
  }
  target.focus();target.print();
}

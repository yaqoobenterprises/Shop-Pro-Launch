import { minorUnitsToDecimal } from "../../lib/decimalMoney";
import { verifyCashbookRevision } from "../../services/cashbookReadService";
import { postedAccountChange } from "../../lib/receiptPresentation";
import { useEffect,useRef,useState } from "react";
import { useBusinessIdentity } from "../../context/BusinessIdentityContext";
import { Download } from "lucide-react";
import { Select } from "../common/Select";
import { Modal } from "../common/Modal";
import { getSecurityPrincipal } from "../../lib/security";
import { exportReportsWorkbook } from "../../services/reportExportService";
import { reportExportRows,type ReportSnapshot,type ReportScope,type ReportGrouping } from "../../services/reportsV2Service";
import { exportToCSV } from "../../lib/utils";
import type { Category,LedgerAccount } from "../../types/ledger";
import { formatKarachiTime } from "../../lib/dates";
import { printReport } from "./reportPrint";
export function ReportsExport({scope,grouping,snapshot,disabled,categories,accounts}:{scope:ReportScope;grouping:ReportGrouping;snapshot:ReportSnapshot|null;disabled:boolean;categories:Category[];accounts:LedgerAccount[]}) {
  const business = useBusinessIdentity();
  const [open,setOpen]=useState(false),[format,setFormat]=useState("xlsx"),[detail,setDetail]=useState("detailed"),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const trigger=useRef<HTMLButtonElement>(null),active=useRef(true),scopeKey=JSON.stringify([scope,grouping,snapshot?.revision,snapshot?.asOf,
    business?.name,business?.address,business?.phone,business?.email]);
  const latest=useRef(scopeKey);latest.current=scopeKey;
  useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
  const exportReport=async()=>{
    if(disabled||!snapshot||busy)return;
    const printTarget=format==="pdf"||format==="print"?window.open("","_blank"):null;
    if((format==="pdf"||format==="print")&&!printTarget){setError("Allow pop-ups to open the printable report.");return;}
    if(printTarget){printTarget.opener=null;printTarget.document.body.textContent="Preparing verified report…";}
    const principal=getSecurityPrincipal(),identity=JSON.stringify([principal?.id,principal?.organizationId]);
    const canDownload=()=>active.current&&latest.current===scopeKey&&identity===JSON.stringify([getSecurityPrincipal()?.id,getSecurityPrincipal()?.organizationId]);
    setBusy(true);setError("");
    try{
      const summaryOnly = detail === "summary" && format !== "csv";
      if (printTarget && !summaryOnly && snapshot.report.totals.transaction_count > 2000) {
        throw new Error("Choose Summary only, Excel, or a smaller date range to print more than 2,000 entries.");
      }
      const fresh = await reportExportRows(scope, snapshot, summaryOnly);
      const report = snapshot.report;
      const verifyDownload = async () => {
        if (!canDownload()) return false;
        if (snapshot.revision !== null) await verifyCashbookRevision(snapshot.revision);
        return canDownload();
      };
      const input = {
        business: business ? { name: business.name, address: business.address, phone: business.phone, email: business.email } : undefined,
        transactions: fresh, categories, ...report.range, type: scope.type, categoryId: scope.categoryId,
        trend: report.trend, grouping: report.grouping, totals: report.totals, summaryOnly,
        accountLabel: scope.accountId === "all" ? "All accounts" : accounts.find(a => a.id === scope.accountId)?.name || "Selected account",
      };
      if (format === "xlsx") await exportReportsWorkbook(input, verifyDownload);
      else {
        if (!(await verifyDownload())) throw new Error("Report scope or session changed. Please retry.");
        if (format === "csv") exportToCSV("Shop-Pro-Transactions-" + report.range.fromDate + "-to",
          ["Date","Time","Type","Category","Account","Amount (PKR)","Adjustment Direction","Description","Notes","Transaction ID","Posted Account Change (Paisa)","Business"],
          fresh.map(row => [row.business_date,formatKarachiTime(row.device_entry_time),row.type,row.category_name||"Uncategorised",
            row.account_name||"Unspecified account",minorUnitsToDecimal(row.amount_paisa),row.adjustment_dir||"",row.raw_text||"",row.note||"",row.id,postedAccountChange(row)??"",business?.name||"Shop Pro"]),report.range.toDate);
        else if (printTarget) printReport(printTarget, input);
      }
      if(active.current)setOpen(false);
    }catch(e){printTarget?.close();if(active.current)setError(e instanceof Error?e.message:"Export failed.");}
    finally{if(active.current)setBusy(false);}
  };
  return <><button ref={trigger} className="button button-primary" type="button" disabled={disabled||busy||!snapshot} onClick={()=>{setError("");setOpen(true);}}><Download size={16}/>Export</button>
    <Modal isOpen={open} onClose={()=>{if(!busy)setOpen(false);}} title="Export report" maxWidth="md" returnFocusRef={trigger}>
      <div className="r2-export-form">
        <label>Format</label><Select aria-label="Export format" value={format} disabled={busy} onChange={e=>setFormat(e.target.value)}><option value="xlsx">Excel (.xlsx)</option><option value="pdf">PDF (Save as PDF)</option><option value="csv">CSV transactions</option><option value="print">Print A4</option></Select>
        {format!=="csv"&&<><label>Contents</label><Select aria-label="Export contents" value={detail} disabled={busy} onChange={e=>setDetail(e.target.value)}><option value="detailed">Detailed report</option><option value="summary">Summary only</option></Select></>}
        <p className="r2-muted">Selected period and filters only. {format==="pdf"?"Choose Save as PDF in the print dialog.":""}</p>
        {error&&<p role="alert">{error}</p>}
        <button type="button" className="button button-primary" disabled={disabled||busy} onClick={()=>void exportReport()}>{busy?"Verifying…":format==="pdf"||format==="print"?"Open print dialog":"Download"}</button>
      </div>
    </Modal></>;
}

import { useRef, useState } from "react";
import { WorkspacePageHeader } from "../layout/WorkspacePageHeader";
import { formatPaisa } from "../../lib/money";
import { getKarachiBusinessDate } from "../../lib/dates";
import { getOfflineQueue } from "../../services/offlineQueue";
import { getCachedAccounts } from "../../services/offlineAccountStore";
import { DEMO_ORGANIZATION_ID } from "../../services/demoModeService";
import { getSecurityPrincipal } from "../../lib/security";

type Topic = "today" | "month" | "expenses" | "balances";
const topics: {id:Topic;label:string}[] = [
  {id:"today",label:"Today's activity"},
  {id:"month",label:"This month's result"},
  {id:"expenses",label:"Where money went"},
  {id:"balances",label:"Account balances"},
];

/** Read-only local walkthrough. Never invokes the cloud AI provider or mutates records. */
export async function readDemoInsight(topic:Topic):Promise<string[]> {
  if (getSecurityPrincipal()?.organizationId !== DEMO_ORGANIZATION_ID) throw new Error("This walkthrough is only available in the demo workspace.");
  if (topic==="balances") {
    const accounts=await getCachedAccounts(DEMO_ORGANIZATION_ID);
    return accounts.filter(a=>a.is_active).map(a=>a.name+": "+formatPaisa(a.balance_paisa));
  }
  const today=getKarachiBusinessDate();
  const from=topic==="today"?today:today.slice(0,7)+"-01";
  const entries=(await getOfflineQueue()).filter(row=>row.organizationId===DEMO_ORGANIZATION_ID && row.businessDate>=from && row.businessDate<=today);
  if(topic==="expenses") {
    const categories=new Map<string,number>();
    for(const row of entries) if(row.type==="expense") {
      const category=row.categoryName||"Uncategorised";
      categories.set(category,(categories.get(category)||0)+row.amountPaisa);
    }
    return [...categories].sort((a,b)=>b[1]-a[1]).map(([name,value])=>name+": "+formatPaisa(value));
  }
  const income=entries.filter(row=>row.type==="income").reduce((sum,row)=>sum+row.amountPaisa,0);
  const expenses=entries.filter(row=>row.type==="expense").reduce((sum,row)=>sum+row.amountPaisa,0);
  return ["Income: "+formatPaisa(income),"Expenses: "+formatPaisa(expenses),"Net result: "+formatPaisa(income-expenses),"Transactions: "+entries.length.toLocaleString()];
}

export function DemoLedgerMate() {
  const [selected,setSelected]=useState<Topic|null>(null);
  const [lines,setLines]=useState<string[]>([]);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const request=useRef(0);
  const choose=async(topic:Topic)=>{
    const id=++request.current;
    setSelected(topic);setLines([]);setBusy(true);setError("");
    try { const result=await readDemoInsight(topic);if(id===request.current)setLines(result); }
    catch { if(id===request.current)setError("Could not read these records. Choose the insight again."); }
    finally { if(id===request.current)setBusy(false); }
  };
  return <section className="sp-workspace-page ledgermate" aria-label="LedgerMate">
    <WorkspacePageHeader view="ai"/>
    <div className="lm-workspace">
      <div className="workspace-panel p-5 min-w-0">
        <h2 className="text-lg font-semibold">Explore your numbers</h2>
        <p className="text-sm text-text-muted mt-2">Choose a financial insight. Answers use local transactions; conversational AI requires sign-in.</p>
        <div className="lm-suggestions mt-5">{topics.map(topic=><button key={topic.id} type="button" aria-pressed={selected===topic.id} onClick={()=>void choose(topic.id)}>{topic.label}</button>)}</div>
        {selected&&<section className="mt-5" aria-live="polite">
          <h3 className="font-semibold mb-2">{topics.find(topic=>topic.id===selected)?.label}</h3>
          {busy?<p>Loading…</p>:error?<p role="alert">{error}</p>:lines.length?<ul className="space-y-2">{lines.map(line=><li key={line}>{line}</li>)}</ul>:<p>No matching entries.</p>}
        </section>}
      </div>
    </div>
  </section>;
}

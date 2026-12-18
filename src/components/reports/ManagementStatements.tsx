import { useCallback,useEffect,useRef,useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { isFeatureEnabled } from "../../config/features";
import { useApp } from "../../context/AppContext";
import { useLedgerRefresh } from "../../hooks/useLedgerRefresh";
import { ledgerAmount,readFinancialStatements,type FinancialStatements,type StatementPeriod } from "../../services/accountLedgerService";
import { Button } from "../common/Button";
import "../credit/customer-credit.css";

const statements = [
  ["profit", "Profit and loss"], ["position", "Balance sheet"], ["trial", "Trial balance"],
] as const;

export function ManagementStatements({from,to}:StatementPeriod) {
  const {user,isDemoMode}=useAuth();
  if (isDemoMode || !user || !isFeatureEnabled("accounting") || !["OWNER","MANAGER"].includes(user.role)) return null;
  return <StatementPanel key={user.id+":"+user.organization_id} from={from} to={to} organizationId={user.organization_id}/>;
}

function StatementPanel({from,to,organizationId}:StatementPeriod & {organizationId:string}) {
  const {openAccountLedger}=useApp();
  const [open,setOpen]=useState(false);
  const [statement,setStatement]=useState<typeof statements[number][0]>("profit");
  const [data,setData]=useState<FinancialStatements>();
  const [error,setError]=useState("");
  const [loading,setLoading]=useState(false);
  const request=useRef(0);
  const load=useCallback(async()=>{
    if(!open) return;
    const token=++request.current;
    setLoading(true);setError("");
    try {
      const result=await readFinancialStatements({from,to});
      if(token===request.current) setData(result);
    } catch(failure) {
      if(token===request.current) {
        setData(undefined);setError(failure instanceof Error ? failure.message : "Statements are unavailable.");
      }
    } finally { if(token===request.current) setLoading(false); }
  },[from,to,open]);
  const invalidate=useCallback(()=>{request.current++;},[]);
  useEffect(()=>{void load();return invalidate;},[load,invalidate]);
  useLedgerRefresh(load,organizationId);
  const report=data?.from===from && data.to===to ? data : undefined;
  return <section className="r2-panel management-statements" aria-labelledby="management-statements">
    <div className="credit-actions"><h2 id="management-statements">Financial statements</h2><Button type="button" variant="secondary"
      aria-expanded={open} onClick={()=>setOpen(!open)}>{open?"Hide statements":"View statements"}</Button></div>
    {open && <>
      <div className="account-filter" role="group" aria-label="Financial report">
        {statements.map(([id,label])=><button key={id} type="button" aria-pressed={id===statement}
          onClick={()=>setStatement(id)}>{label}</button>)}
      </div>
      {loading && <p role="status">Verifying statements…</p>}
      {error && <p role="alert" className="credit-error">{error} <button type="button" onClick={()=>void load()}>Retry</button></p>}
      {report && <>
        {report.categoryReviewCount>0 && <p className="credit-info">Some older entries use general income or expense accounts because their original categories could not be verified.</p>}
        {report.position.reviewMinor!=="0" && <p className="credit-info">Unclassified adjustments affect the balance sheet. Review account 3950.</p>}
        {statement==="profit" && <section className="statement-sheet" aria-label="Profit and loss">
          <dl className="statement-rows">
            <div><dt>Revenue</dt><dd>{ledgerAmount(report.income.incomeMinor)}</dd></div>
            <div><dt>Expenses</dt><dd>{ledgerAmount(report.income.expenseMinor)}</dd></div>
            <div className="statement-total"><dt>Net result</dt><dd>{ledgerAmount(report.income.netMinor)}</dd></div>
          </dl>
        </section>}
        {statement==="position" && <section className="statement-sheet" aria-label="Balance sheet">
          <p className="credit-help">Balances as of the end date.</p>
          <dl className="statement-rows">
            <div><dt>Assets</dt><dd>{ledgerAmount(report.position.assetMinor)}</dd></div>
            <div><dt>Liabilities</dt><dd>{ledgerAmount(report.position.liabilityMinor)}</dd></div>
            <div><dt>Owner equity</dt><dd>{ledgerAmount(report.position.equityMinor)}</dd></div>
            <div><dt>Accumulated earnings</dt><dd>{ledgerAmount(report.position.retainedResultMinor)}</dd></div>
            {report.position.reviewMinor!=="0" && <div><dt>Unclassified adjustments</dt><dd>{ledgerAmount(report.position.reviewMinor)}</dd></div>}
          </dl>
        </section>}
        {statement==="trial" && <section className="statement-sheet" aria-label="Trial balance">
          <div className="credit-table-scroll" role="region" tabIndex={0} aria-label="Trial balance">
            <table className="credit-table"><thead><tr><th>Account</th><th className="credit-number">Opening</th><th className="credit-number">Debits</th>
              <th className="credit-number">Credits</th><th className="credit-number">Closing</th></tr></thead>
              <tbody>{report.accounts.filter(row=>[row.openingMinor,row.debitMinor,row.creditMinor,row.closingMinor].some(value=>value!=="0")).map(row=><tr key={row.accountNumber}>
                <td><button className="credit-link" type="button" onClick={()=>openAccountLedger({number:row.accountNumber})}>{row.accountNumber} · {row.name}</button></td>
                <td className="credit-number">{ledgerAmount(row.openingMinor,true)}</td><td className="credit-number">{ledgerAmount(row.debitMinor)}</td>
                <td className="credit-number">{ledgerAmount(row.creditMinor)}</td><td className="credit-number">{ledgerAmount(row.closingMinor,true)}</td>
              </tr>)}</tbody><tfoot><tr><th>Total</th><td className="credit-number">{ledgerAmount(report.trial.openingMinor)}</td>
                <td className="credit-number">{ledgerAmount(report.trial.debitMinor)}</td><td className="credit-number">{ledgerAmount(report.trial.creditMinor)}</td>
                <td className="credit-number">{ledgerAmount(report.trial.closingMinor)}</td></tr></tfoot></table>
          </div>
        </section>}
      </>}
    </>}
  </section>;
}

import { useCallback,useEffect,useRef,useState } from "react";
import { useLedgerRefresh } from "../../hooks/useLedgerRefresh";
import { formatDisplayDate } from "../../lib/dates";
import { ledgerAmount } from "../../services/accountLedgerService";
import { readPersonStatement,type PersonStatement } from "../../services/peopleService";
import { Button } from "../common/Button";

export function PersonHistory({personId,organizationId}:{personId:string;organizationId:string}) {
  const [statement,setStatement]=useState<PersonStatement>();
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState("");
  const request=useRef(0);
  const invalidate=useCallback(()=>{request.current++;},[]);
  const load=useCallback(async(previous?:PersonStatement)=>{
    const token=++request.current;
    setLoading(true);setError("");
    try {
      const result=await readPersonStatement(personId,previous);
      if(token===request.current) setStatement(result);
    } catch(failure) {
      if(token===request.current) {
        setStatement(undefined);setError(failure instanceof Error ? failure.message : "The statement could not be loaded.");
      }
    } finally { if(token===request.current) setLoading(false); }
  },[personId]);
  useEffect(()=>{void load();return invalidate;},[load,invalidate]);
  useLedgerRefresh(load,organizationId);
  return <section className="credit-history-heading">
    <h3>Transaction history</h3>
    <p>Running balances include advances. Amounts below zero show a remaining advance.</p>
    {error && <p role="alert" className="credit-error">{error} <button type="button" onClick={()=>void load()}>Retry</button></p>}
    {loading && <p role="status">Loading history…</p>}
    {statement?.rows.length ? <div className="credit-table-scroll people-history-scroll" role="region" aria-label="Person transaction history" tabIndex={0}>
      <table className="credit-table people-history" role="table"><thead role="rowgroup"><tr role="row"><th scope="col">Date / entry</th><th scope="col">Account</th><th scope="col" className="credit-number">Change</th>
        <th scope="col" className="credit-number">Owes you</th><th scope="col" className="credit-number">You owe</th></tr></thead>
        <tbody role="rowgroup">{statement.rows.map(row=><tr role="row" key={row.id}>
          <td><strong>{formatDisplayDate(row.date)}</strong><span>{row.description}</span></td>
          <td>{row.side==="receivable"?"Receivable":"Payable"}</td>
          <td className="credit-number"><small className="people-history-label">Change</small>{ledgerAmount(row.changeMinor)}</td>
          <td className="credit-number"><small className="people-history-label">Owes you</small>{ledgerAmount(row.receivableMinor)}</td>
          <td className="credit-number"><small className="people-history-label">You owe</small>{ledgerAmount(row.payableMinor)}</td>
        </tr>)}</tbody>
      </table>
    </div> : statement && !loading && <p>No transactions yet.</p>}
    {statement?.hasMore && <Button type="button" variant="secondary" disabled={loading} onClick={()=>void load(statement)}>Load more entries</Button>}
  </section>;
}

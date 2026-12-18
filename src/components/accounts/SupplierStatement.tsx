import { useCallback, useEffect, useRef, useState } from "react";
import { readSupplierStatement, type SupplierStatement as Statement, type SupplierAction, type SupplierBalance } from "../../services/partyBalanceService";
import { formatCreditAmount } from "../../services/customerCreditService";
import { useLedgerRefresh } from "../../hooks/useLedgerRefresh";
import { formatDisplayDate } from "../../lib/dates";
import { Button } from "../common/Button";
import { SupplierQuickEntry } from "./SupplierQuickEntry";
import type { SupplierPostingAction } from "../../services/partyBalanceService";

export function SupplierStatement({ id, onBack, onLedger, onManage }: { id: string; onBack: () => void; onLedger?: (number:string)=>void; onManage: (action: SupplierAction, supplier: SupplierBalance) => void }) {
  const [data, setData] = useState<Statement>();
  const [posting, setPosting] = useState<{ action: SupplierPostingAction; supplier: SupplierBalance; entryId?: string }>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const epoch = useRef(0);
  const load = useCallback(async (after: Parameters<typeof readSupplierStatement>[1] = {}) => {
    const request = ++epoch.current;
    setLoading(true); setError(""); setData(undefined);
    try { const result = await readSupplierStatement(id, after); if (epoch.current === request) setData(result); }
    catch (failure) { if (epoch.current === request) setError(failure instanceof Error ? failure.message : "Account statement unavailable."); }
    finally { if (epoch.current === request) setLoading(false); }
  }, [id]);
  const cancel = useCallback(() => { epoch.current++; }, []);
  useEffect(() => { void load(); return cancel; }, [load, cancel]);
  useLedgerRefresh(load);
  return <section className="credit-detail" aria-label="Payable statement" aria-busy={loading}>
    <div className="credit-detail-heading"><Button type="button" variant="ghost" onClick={onBack}>Payable accounts</Button>
      <Button type="button" variant="secondary" disabled={loading} onClick={() => void load()}>Refresh statement</Button></div>
    {loading && <p role="status">Loading account statement…</p>}
    {error && <p role="alert" className="credit-error">{error}</p>}
    {posting && <SupplierQuickEntry supplier={posting.supplier} initialAction={posting.action} entryId={posting.entryId} onClose={() => setPosting(undefined)} onPosted={() => { setPosting(undefined); void load(); }} />}
    {data && <>
      <div><span className="credit-eyebrow">{data.contact.accountNumber}</span><h2>{data.contact.name}</h2></div>
      <div className="credit-actions">{onLedger && <Button type="button" variant="secondary" onClick={()=>onLedger(data.contact.accountNumber)}>View ledger</Button>}{data.contact.active ? <>
        <Button type="button" onClick={() => setPosting({ action: "BILL", supplier: data.contact })}>Credit expense</Button>
        <Button type="button" variant="secondary" onClick={() => setPosting({ action: "BORROW", supplier: data.contact })}>Cash borrowed</Button>
        <Button type="button" variant="secondary" onClick={() => setPosting({ action: "PAY", supplier: data.contact })}>Make payment</Button>
        <Button type="button" variant="secondary" onClick={() => onManage("EDIT", data.contact)}>Edit</Button>
        <Button type="button" variant="ghost" disabled={data.contact.dueMinor !== "0" || data.contact.advanceMinor !== "0"} onClick={() => onManage("ARCHIVE", data.contact)}>Remove account</Button>
      </> : <Button type="button" variant="secondary" onClick={() => onManage("RESTORE", data.contact)}>Restore account</Button>}</div>
      <dl className="credit-metrics">
        <div><dt>Outstanding</dt><dd>{formatCreditAmount(data.contact.dueMinor)}</dd></div>
        <div><dt>Overdue</dt><dd>{formatCreditAmount(data.contact.overdueMinor)}</dd></div>
        <div><dt>Advance</dt><dd>{formatCreditAmount(data.contact.advanceMinor)}</dd></div>
      </dl>
      <h3>Documents</h3>
      <div className="credit-table-scroll" role="region" aria-label="Payable documents" tabIndex={0}><table className="credit-table">
        <thead><tr><th>Date / entry</th><th>Amount</th><th>Outstanding</th><th>Reference</th><th>Actions</th></tr></thead>
        <tbody>{data.documents.map(row => <tr key={row.id} data-voided={Boolean(row.voidedAt)}>
          <td>{formatDisplayDate(row.date)} · {row.kind === "LOAN" ? "Cash borrowed" : row.kind === "BILL" ? "Credit expense" : row.kind}{row.voidedAt && " · Cancelled"}</td><td>{formatCreditAmount(row.amountMinor)}</td>
          <td>{formatCreditAmount(row.remainingMinor)}</td><td>{row.reference || row.note || "—"}</td><td>{data.contact.active && !row.voidedAt && !row.stockLinked && (row.kind === 'BILL' || row.kind === 'LOAN') && <button type="button" className="credit-link" onClick={() => setPosting({ action: 'VOID_DOCUMENT', supplier: data.contact, entryId: row.id })}>Cancel</button>}</td></tr>)}</tbody>
      </table></div>
      {!data.documents.length && <p>No documents on this page.</p>}
      {data.documentsMore && data.documentsCursor && <Button type="button" variant="secondary" onClick={() => void load({ documentsAfter: data.documentsCursor! })}>Older documents</Button>}
      <h3>Payments and advances</h3>
      <div className="credit-table-scroll" role="region" aria-label="Payments" tabIndex={0}><table className="credit-table">
        <thead><tr><th>Date / entry</th><th>Amount</th><th>Account</th><th>Reference</th><th>Actions</th></tr></thead>
        <tbody>{data.payments.map(row => <tr key={row.id} data-voided={Boolean(row.voidedAt)}>
          <td>{formatDisplayDate(row.date)} · {row.opening ? "Opening advance" : "Payment"}{row.voidedAt && " · Cancelled"}</td>
          <td>{formatCreditAmount(row.amountMinor)}</td><td>{row.accountName || "—"}</td><td>{row.reference || row.note || "—"}</td><td>{data.contact.active && !row.voidedAt && !row.stockDocumentId && !row.opening && <button type="button" className="credit-link" onClick={() => setPosting({ action: 'VOID_PAYMENT', supplier: data.contact, entryId: row.id })}>Cancel</button>}</td></tr>)}</tbody>
      </table></div>
      {!data.payments.length && <p>No payments on this page.</p>}
      {data.paymentsMore && data.paymentsCursor && <Button type="button" variant="secondary" onClick={() => void load({ paymentsAfter: data.paymentsCursor! })}>Older payments</Button>}
    </>}
  </section>;
}

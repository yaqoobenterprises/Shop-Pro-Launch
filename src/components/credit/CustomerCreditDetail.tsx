import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Plus, Wallet, Pencil, Archive, RotateCcw } from 'lucide-react';
import { readCustomer, creditAmount, formatCreditAmount } from '../../services/customerCreditService';
import { formatDisplayDate } from '../../lib/dates';
import type { CreditCustomer, CreditRequest, CustomerDetail } from '../../types/customerCredit';
import type { CreditForm } from './CustomerCreditForm';
import { Button } from '../common/Button';
import { useConfirmation } from '../common/useConfirmation';

const kindLabels = { SALE:'Credit sale',LOAN:'Cash lent',OPENING:'Opening balance',PAYMENT:'Payment received',OPENING_ADVANCE:'Opening advance' };
export function CustomerCreditDetail({ customerId,revision,busy,onBack,onForm,onSubmit,onLedger }: {
  customerId:string; revision:number; busy:boolean; onBack:()=>void; onForm:(form:CreditForm)=>void;
  onSubmit:(request:CreditRequest)=>void; onLedger?: (number:string)=>void;
}) {
  const [detail,setDetail] = useState<CustomerDetail>();
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState('');
  const request = useRef(0);
  const { confirm,confirmationDialog } = useConfirmation();
  const load = useCallback(async (previous?:CustomerDetail) => {
    const epoch = ++request.current;
    setLoading(true); setError('');
    try {
      const result = await readCustomer(customerId,previous?.cursor ? { historyAfter:previous.cursor,revision:previous.revision } : {});
      if (epoch!==request.current) return;
      setDetail(previous ? { ...result,history:[...previous.history,...result.history] } : result);
    } catch (failure) {
      if (epoch===request.current) setError(failure instanceof Error ? failure.message : 'The customer statement could not load.');
    } finally { if (epoch===request.current) setLoading(false); }
  }, [customerId]);
  const cancel = useCallback(() => { request.current++; },[]);
  useEffect(() => { void load(); return cancel; }, [load,revision,cancel]);
  const customer = detail?.contact;
  const changeState = async (contact:CreditCustomer) => {
    if (!await confirm({ title:contact.active ? 'Archive customer?' : 'Restore customer?',
      description:contact.active ? 'The settled account will remain available in Archived customers.' : 'This customer will be available for new sales and payments again.',
      action:contact.active ? 'Archive customer' : 'Restore customer' })) return;
    onSubmit({ action:contact.active ? 'ARCHIVE' : 'RESTORE',data:{ customerId:contact.id,version:contact.version } });
  };
  return <section className="credit-detail" aria-label="Customer statement" aria-busy={loading}>
    <div className="credit-detail-heading"><Button type="button" variant="ghost" onClick={onBack}><ArrowLeft size={16} />Customers</Button>
      <Button type="button" variant="secondary" disabled={loading} onClick={()=>void load()}>Refresh statement</Button></div>
    {loading && !detail && <p role="status">Loading customer statement…</p>}
    {error && <p role="alert" className="credit-error">{error} <button type="button" onClick={()=>void load()}>Retry statement</button></p>}
    {customer && <>
      <header className="credit-customer-heading"><div><span className="credit-eyebrow">{customer.accountNumber}{!customer.active && ' · Archived'}</span>
        <h2>{customer.name}</h2>{customer.phone && <p>{customer.phone}</p>}{customer.notes && <p>{customer.notes}</p>}</div>
        <div className="credit-actions">
          {onLedger && <Button type="button" variant="secondary" onClick={()=>onLedger(customer.accountNumber)}>View ledger</Button>}
          {customer.active && <><Button type="button" disabled={busy || loading} onClick={()=>onForm({ kind:'SALE',customer })}><Plus size={16} />New credit sale</Button>
            <Button type="button" variant="secondary" disabled={busy || loading} onClick={()=>onForm({ kind:'LEND',customer })}>Cash lent</Button>
            <Button type="button" variant="secondary" disabled={busy || loading} onClick={()=>onForm({ kind:'RECEIVE',customer })}><Wallet size={16} />Receive payment</Button>
            <Button type="button" variant="ghost" disabled={busy || loading} onClick={()=>onForm({ kind:'EDIT',customer })}><Pencil size={15} />Edit</Button></>}
          <Button type="button" variant="ghost" disabled={busy || loading || (customer.active && (creditAmount(customer.dueMinor)>0 || creditAmount(customer.advanceMinor)>0))}
            onClick={()=>void changeState(customer)}>{customer.active ? <Archive size={15} /> : <RotateCcw size={15} />}{customer.active ? 'Archive' : 'Restore'}</Button>
        </div></header>
      <dl className="credit-metrics">
        <div><dt>Outstanding balance</dt><dd>{formatCreditAmount(customer.dueMinor)}</dd></div>
        <div data-tone="warning"><dt>Overdue</dt><dd>{formatCreditAmount(customer.overdueMinor)}</dd></div>
        <div><dt>Available advance</dt><dd>{formatCreditAmount(customer.advanceMinor)}</dd></div>
      </dl>
      <div className="credit-history-heading"><h3>Account history</h3><p>Newest first. Running balances include active entries; “advance” means the customer has credit.</p></div>
      {detail.history.length===0 ? <div className="credit-empty"><strong>No entries yet</strong><p>Record a credit sale or receive an advance to start this account.</p></div>
        : <div className="credit-table-scroll" role="region" aria-label={`${customer.name} account history`} tabIndex={0}><table className="credit-table">
          <caption className="sr-only">{customer.name} account history</caption>
          <thead><tr><th scope="col">Date / entry</th><th scope="col">Details</th><th scope="col" className="credit-number">Amount</th><th scope="col" className="credit-number">Running balance</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{detail.history.map(entry=>{
            const balance = creditAmount(entry.runningMinor);
            const moneyIn = entry.kind==='PAYMENT' || entry.kind==='OPENING_ADVANCE';
            return <tr key={entry.id} data-voided={Boolean(entry.voidedAt)}>
              <td><strong>{kindLabels[entry.kind]}</strong><small>{formatDisplayDate(entry.date)}{entry.voidedAt && ' · Cancelled'}</small></td>
              <td><span>{entry.reference || entry.note || '—'}</span>{entry.reference && entry.note && <small>{entry.note}</small>}
                {entry.accountName && <small>{entry.accountName}</small>}
                {(entry.kind==='SALE' || entry.kind==='LOAN') && !entry.voidedAt && <small>Outstanding: {formatCreditAmount(entry.remainingMinor)}{entry.dueDate ? ` · Due ${formatDisplayDate(entry.dueDate)}` : ''}</small>}
                {(entry.kind==='SALE' || entry.kind==='LOAN') && !entry.voidedAt && entry.amountMinor!==entry.remainingMinor && <small>Payments / advance applied: {formatCreditAmount(String(BigInt(entry.amountMinor)-BigInt(entry.remainingMinor)))}</small>}
                {entry.voidReason && <small>Reason: {entry.voidReason}</small>}</td>
              <td className="credit-number"><strong>{moneyIn ? '−' : '+'}{formatCreditAmount(entry.amountMinor)}</strong></td>
              <td className="credit-number"><strong>{formatCreditAmount(String(Math.abs(balance)))}</strong><small>{balance<0 ? 'advance' : balance>0 ? 'outstanding' : 'settled'}</small></td>
              <td>{entry.manageable && !entry.voidedAt && customer.active && <button type="button" className="credit-link" disabled={busy || loading}
                aria-label={`Cancel ${kindLabels[entry.kind].toLowerCase()} of ${formatCreditAmount(entry.amountMinor)} on ${entry.date}`}
                onClick={()=>onForm({ kind:'CANCEL',customer,entry })}>Cancel</button>}</td>
            </tr>;
          })}</tbody></table></div>}
      {detail.hasMore && <div className="credit-pagination"><Button type="button" variant="secondary" disabled={loading || Boolean(error)} onClick={()=>void load(detail)}>Load older entries</Button></div>}
    </>}
    {confirmationDialog}
  </section>;
}

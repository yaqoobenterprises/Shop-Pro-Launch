import { useState, type FormEvent } from 'react';
import { useBusinessDate } from '../../hooks/useBusinessDate';
import { parseInputToPaisa, formatPaisa } from '../../lib/money';
import { formatCreditAmount } from '../../services/customerCreditService';
import type { CreditCustomer, CreditRequest, CreditHistoryEntry } from '../../types/customerCredit';
import type { LedgerAccount } from '../../types/ledger';
import { Modal } from '../common/Modal';
import { Input } from '../common/Input';
import { Select } from '../common/Select';
import { Button } from '../common/Button';

export type CreditForm = { kind:'CREATE' } | { kind:'EDIT' | 'SALE' | 'RECEIVE' | 'LEND'; customer:CreditCustomer }
  | { kind:'CANCEL'; customer:CreditCustomer; entry:CreditHistoryEntry };
export function CustomerCreditForm({ form,accounts,accountError,onRetryAccounts,busy,unconfirmed,error,onSubmit,onClose }: {
  form:CreditForm; accounts:LedgerAccount[]; accountError:string; onRetryAccounts:()=>void;
  busy:boolean; unconfirmed:boolean; error:string; onSubmit:(request?:CreditRequest)=>void; onClose:()=>void;
}) {
  const today = useBusinessDate();
  const customer = form.kind==='CREATE' ? undefined : form.customer;
  const [name,setName] = useState(customer?.name ?? '');
  const [phone,setPhone] = useState(customer?.phone ?? '');
  const [notes,setNotes] = useState(customer?.notes ?? '');
  const [amount,setAmount] = useState('');
  const [paid,setPaid] = useState('');
  const [openingDirection,setOpeningDirection] = useState('DUE');
  const [date,setDate] = useState(today);
  const [dueDate,setDueDate] = useState('');
  const [reference,setReference] = useState('');
  const [note,setNote] = useState('');
  const [accountId,setAccountId] = useState(accounts.find(a=>a.is_default)?.id ?? (accounts.length===1 ? accounts[0].id : ''));
  const [invalid,setInvalid] = useState('');
  const contactForm = form.kind==='CREATE' || form.kind==='EDIT';
  const parsed = parseInputToPaisa(amount || '0',{ allowZero:true });
  const received = parseInputToPaisa(paid || '0',{ allowZero:true });
  const needsAccount = form.kind==='LEND' || form.kind==='RECEIVE' || (form.kind==='SALE' && received.paisa>0);
  const title = { CREATE:'Add customer',EDIT:'Edit customer',SALE:'New credit sale',RECEIVE:'Receive payment',LEND:'Cash lent',CANCEL:'Cancel entry' }[form.kind];
  const netAfter = customer && parsed.isValid && received.isValid
    ? BigInt(customer.dueMinor)-BigInt(customer.advanceMinor)+(form.kind==='SALE' ? BigInt(parsed.paisa)-BigInt(received.paisa) : form.kind==='LEND' ? BigInt(parsed.paisa) : -BigInt(parsed.paisa)) : null;
  const validPreview = netAfter!==null && netAfter<=BigInt(Number.MAX_SAFE_INTEGER) && netAfter>=-BigInt(Number.MAX_SAFE_INTEGER);
  const submit = (event:FormEvent) => {
    event.preventDefault();
    if (unconfirmed) { onSubmit(); return; }
    setInvalid('');
    const data:CreditRequest['data'] = customer ? { customerId:customer.id } : {};
    if (form.kind==='CANCEL') {
      if (note.trim().length<3) { setInvalid('Enter a cancellation reason of at least 3 characters.'); return; }
      onSubmit({ action:['SALE','LOAN','OPENING'].includes(form.entry.kind) ? 'VOID_DOCUMENT' : 'VOID_PAYMENT',
        data:{ ...data,entryId:form.entry.id,reason:note.trim() } });
      return;
    }
    if (contactForm) {
      if (!name.trim()) { setInvalid('Enter the customer name.'); return; }
      Object.assign(data,{ name:name.trim(),phone:phone.trim(),notes });
      if (form.kind==='EDIT') data.version=form.customer.version;
      else {
        if (!parsed.isValid || parsed.paisa>99_999_999_999_999) { setInvalid('Enter a valid opening amount.'); return; }
        Object.assign(data,{ openingMinor:String(parsed.paisa),openingDirection,date });
      }
    } else {
      if (!parsed.isValid || parsed.paisa<=0 || parsed.paisa>99_999_999_999_999) { setInvalid('Enter a positive amount with up to two decimal places.'); return; }
      if (!date || date>today) { setInvalid('Choose a date on or before today.'); return; }
      if (form.kind==='SALE' && (!received.isValid || received.paisa>parsed.paisa)) { setInvalid('Received now must be between zero and the sale total.'); return; }
      if (dueDate && dueDate<date) { setInvalid('Due date must be on or after the sale date.'); return; }
      if (needsAccount && !accounts.some(a=>a.id===accountId && a.is_active)) { setInvalid('Choose an active cash/bank account.'); return; }
      Object.assign(data,{ amountMinor:String(parsed.paisa),date,reference,note });
      if (form.kind==='SALE') Object.assign(data,{ paidMinor:String(received.paisa),dueDate });
      if (needsAccount) data.accountId=accountId;
    }
    onSubmit({ action:form.kind,data });
  };
  return <Modal isOpen isBusy={busy} onClose={onClose} title={title}
    description={customer ? customer.name : 'Create a customer account and optionally bring forward an existing balance.'} maxWidth="lg">
    <form className="credit-form" onSubmit={submit}>
      <fieldset disabled={busy || unconfirmed}>
        {contactForm ? <>
          <Input label="Customer name" required maxLength={100} autoFocus value={name} onChange={e=>setName(e.target.value)} />
          <Input label="Phone (optional)" type="tel" maxLength={40} value={phone} onChange={e=>setPhone(e.target.value)} />
          <Input label="Customer notes (optional)" maxLength={500} value={notes} onChange={e=>setNotes(e.target.value)} />
          {form.kind==='CREATE' && <>
            <label className="credit-field">Opening amount type<Select aria-label="Opening amount type" value={openingDirection} onChange={e=>setOpeningDirection(e.target.value)}>
              <option value="DUE">Customer owes us</option><option value="ADVANCE">Customer has an advance</option>
            </Select></label>
            <Input label="Opening amount (optional)" inputMode="decimal" placeholder="0.00" value={amount} onChange={e=>setAmount(e.target.value)} />
            <Input label="Opening date" type="date" max={today} required value={date} onChange={e=>setDate(e.target.value)} />
            <p className="credit-help">Opening amounts do not generate income or change Cash/Bank balances.</p>
          </>}
        </> : form.kind==='CANCEL' ? <>
          <p>Cancel {form.entry.kind==='SALE' ? 'credit sale' : 'entry'} of <strong>{formatCreditAmount(form.entry.amountMinor)}</strong> dated {form.entry.date}.</p>
          <p className="credit-help">{form.entry.kind==='LOAN' ? 'Cancelling this loan reverses the original cash outflow. Any repayments remain recorded and are reapplied or retained as an advance.' : form.entry.kind==='SALE' || form.entry.kind==='OPENING'
            ? 'Received money stays in the account and is reapplied to other debt or retained as an advance. Cancelling a sale does not issue a cash refund.'
            : form.entry.kind==='OPENING_ADVANCE' ? 'This removes the opening advance without moving cash.' : 'The original receiving account will be reduced and unpaid debt may reopen.'}</p>
          <Input label="Cancellation reason" required minLength={3} maxLength={500} autoFocus value={note} onChange={e=>setNote(e.target.value)} />
        </> : <>
          {form.kind==='LEND' && <p className="credit-info">Cash decreases and the receivable increases. No expense or income is recorded. Use Receive payment for repayments.</p>}
          {form.kind==='SALE' && <p className="credit-info">Record goods or services already supplied. The full sale generates income now; later collection does not generate income again.</p>}
          <Input label={form.kind==='SALE' ? 'Sale total' : form.kind==='LEND' ? 'Amount lent' : 'Amount received'} inputMode="decimal" required autoFocus placeholder="0.00" value={amount} onChange={e=>setAmount(e.target.value)} />
          <Input label={form.kind==='SALE' ? 'Sale date' : form.kind==='LEND' ? 'Loan date' : 'Payment date'} type="date" required max={today} value={date} onChange={e=>setDate(e.target.value)} />
          {form.kind==='SALE' && <div className="credit-form-grid">
            <Input label="Received now" inputMode="decimal" placeholder="0.00" value={paid} onChange={e=>setPaid(e.target.value)} />
            <Input label="Due date (optional)" type="date" min={date} value={dueDate} onChange={e=>setDueDate(e.target.value)} />
          </div>}
          {needsAccount && <label className="credit-field">{form.kind==='LEND' ? 'Paying account' : 'Receiving account'}<Select aria-label={form.kind==='LEND' ? 'Paying account' : 'Receiving account'} required value={accountId} onChange={e=>setAccountId(e.target.value)}>
            <option value="">Choose an account</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
          </Select></label>}
          <Input label="Reference (optional)" maxLength={100} value={reference} onChange={e=>setReference(e.target.value)} />
          <Input label="Description / note (optional)" maxLength={500} value={note} onChange={e=>setNote(e.target.value)} />
          {validPreview && customer && <dl className="credit-preview">
            <div><dt>Current outstanding</dt><dd>{formatCreditAmount(customer.dueMinor)}</dd></div>
            <div><dt>Available advance</dt><dd>{formatCreditAmount(customer.advanceMinor)}</dd></div>
            {form.kind==='SALE' && <div><dt>Income generated</dt><dd>{formatPaisa(parsed.paisa)}</dd></div>}
            <div><dt>{form.kind==='LEND' ? 'Cash/Bank decrease' : 'Cash/Bank increase'}</dt><dd>{formatPaisa(form.kind==='SALE' ? received.paisa : parsed.paisa)}</dd></div>
            <div><dt>Outstanding after saving</dt><dd>{formatPaisa(Number(netAfter!>0n ? netAfter : 0n))}</dd></div>
            <div><dt>Advance after saving</dt><dd>{formatPaisa(Number(netAfter!<0n ? -netAfter! : 0n))}</dd></div>
          </dl>}
          <p className="credit-help">Payments and available advances automatically clear the oldest outstanding entries first. The server verifies current balances when saving.</p>
        </>}
      </fieldset>
      {needsAccount && accountError && <p className="credit-error" role="alert">{accountError} <button type="button" onClick={onRetryAccounts}>Retry accounts</button></p>}
      {(invalid || error) && <p className="credit-error" role="alert">{invalid || error}</p>}
      {unconfirmed && <p role="status">A posting is awaiting confirmation. Retry checks that same posting.</p>}
      <div className="credit-form-actions"><Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Close</Button>
        <Button type="submit" variant={form.kind==='CANCEL' ? 'danger' : 'primary'} isLoading={busy} disabled={needsAccount && Boolean(accountError) && !unconfirmed}>
          {unconfirmed ? 'Check posting' : form.kind==='SALE' ? 'Save credit sale' : form.kind==='RECEIVE' ? 'Receive payment' : form.kind==='LEND' ? 'Record cash lent' : form.kind==='CANCEL' ? 'Cancel entry' : 'Save customer'}
        </Button></div>
    </form>
  </Modal>;
}

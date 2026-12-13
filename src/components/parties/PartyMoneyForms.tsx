import { useEffect, useState } from 'react';
import { Input } from '../common/Input';
import { Button } from '../ui/button';
import { partyService } from '../../services/partyService';
import { getKarachiBusinessDate } from '../../lib/dates';
import { inventoryMinor, inventoryMoney, inventoryPrice } from '../../lib/inventoryNumbers';
import type { LedgerAccount } from '../../types/ledger';
import type { PartyContact, PartyDocument, PartyPayment } from '../../types/parties';
import type { PartySubmit } from './PartyContactForm';
import { PartySelect } from './PartySelect';
import { DocumentLineEditor } from './DocumentLineEditor';
import { documentLineTotal } from '../../lib/documentLines';
import type { DocumentLine } from '../../types/parties';

function usePaymentAccounts(org: string) {
  const [accounts, setAccounts] = useState<Pick<LedgerAccount, 'id' | 'name' | 'is_default'>[]>([]), [error, setError] = useState(''), [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true; setLoading(true); setError(''); setAccounts([]);
    partyService.accounts(org).then(rows => { if (active) setAccounts(rows); })
      .catch(() => { if (active) setError('Payment accounts could not load. Reconnect and retry.'); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [org, version]);
  return { accounts, error, loading, retry: () => setVersion(value => value + 1) };
}
export const documentLabel = (document: PartyDocument) => document.reference || `${document.kind === 'OPENING' ? 'Opening balance' : document.kind === 'SALE' ? 'Credit sale' : 'Supplier bill'} · ${document.date}`;

export function PartyMoneyForm({ org, contact, documentMode, documents, target, locked, onSubmit, moreDocuments, onMore, moreBusy }: {
  org: string;
  contact: PartyContact; documentMode: boolean; documents: PartyDocument[]; target?: PartyDocument; locked: boolean;
  onSubmit: PartySubmit; moreDocuments: boolean; onMore: () => void; moreBusy: boolean;
}) {
  const customer = contact.kind === 'CUSTOMER', accounts = usePaymentAccounts(org);
  const [amount, setAmount] = useState(target ? inventoryPrice(target.remainingMinor) : '');
  const [paid, setPaid] = useState('0'), [date, setDate] = useState(getKarachiBusinessDate()), [dueDate, setDueDate] = useState('');
  const [accountId, setAccountId] = useState(''), [documentId, setDocumentId] = useState(target?.id || 'advance');
  const [reference, setReference] = useState(''), [note, setNote] = useState(''), [error, setError] = useState('');
  const [itemized, setItemized] = useState(false), [lines, setLines] = useState<DocumentLine[]>([]);
  let calculated = ''; try { if (lines.length) calculated = inventoryPrice(documentLineTotal(lines)); } catch { /* Report invalid amounts on submit. */ }
  const available = documents.filter(document => !document.voidedAt && BigInt(document.remainingMinor) > 0n);
  const activeAccount = accountId || accounts.accounts.find(account => account.is_default)?.id || accounts.accounts[0]?.id || '';
  let cashRequired = !documentMode;
  try { cashRequired ||= BigInt(inventoryMinor(paid)) > 0n; } catch { cashRequired = true; }
  return <form className="party-form" onSubmit={event => {
    event.preventDefault(); setError('');
    try {
      if (documentMode && itemized && !lines.length) throw new Error('Add at least one item or service line.');
      const amountMinor = documentMode && itemized ? documentLineTotal(lines) : inventoryMinor(amount), paidMinor = documentMode ? inventoryMinor(paid) : '0';
      if (BigInt(amountMinor) <= 0n) throw new Error('Enter an amount greater than zero.');
      if (BigInt(paidMinor) > BigInt(amountMinor)) throw new Error('Amount paid cannot exceed the document total.');
      if (cashRequired && !accounts.accounts.some(account => account.id === activeAccount)) throw new Error('Choose an active payment account.');
      onSubmit(documentMode ? 'DOCUMENT' : 'PAYMENT', { partyId: contact.id, amountMinor, paidMinor, date, dueDate,
        accountId: activeAccount, reference, note, ...(documentMode && itemized ? { lines } : {}), ...(!documentMode && documentId !== 'advance' ? { documentId } : {}) });
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Review the amounts.'); }
  }}>
    <fieldset disabled={locked} className="party-form">
      {documentMode && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={itemized} onChange={event => setItemized(event.target.checked)} />Include inventory items / services</label>}
      {documentMode && itemized && <DocumentLineEditor org={org} customer={customer} lines={lines} onChange={setLines} locked={locked} />}
      <Input label={documentMode ? 'Document total (Rs)' : customer ? 'Amount received (Rs)' : 'Amount paid (Rs)'} inputMode="decimal" required readOnly={documentMode && itemized} value={documentMode && itemized ? calculated : amount} onChange={event => setAmount(event.target.value)} />
      {documentMode ? <>
        <Input label={customer ? 'Received now (Rs)' : 'Paid now (Rs)'} inputMode="decimal" required value={paid} onChange={event => setPaid(event.target.value)} />
        <Input label="Due date (optional)" type="date" min={date} value={dueDate} onChange={event => setDueDate(event.target.value)} />
        {!itemized && <p className="party-hint">Amount-only records do not change stock. Include inventory items to link this document to stock.</p>}
      </> : <>
        <PartySelect label="Apply payment to" value={documentId} onChange={setDocumentId}>
          <option value="advance">Keep as an advance</option>
          {available.map(document => <option value={document.id} key={document.id}>{documentLabel(document)} · {inventoryMoney(document.remainingMinor)} unpaid</option>)}
        </PartySelect>
        {moreDocuments && <Button type="button" variant="outline" disabled={moreBusy} onClick={onMore}>Load older documents</Button>}
        <p className="party-hint">Any amount above the selected unpaid balance stays as an advance.</p>
      </>}
      <Input label={documentMode ? 'Document date' : 'Payment date'} type="date" max={getKarachiBusinessDate()} required value={date} onChange={event => setDate(event.target.value)} />
      {cashRequired && <>
        <PartySelect label={customer ? 'Received into' : 'Paid from'} required value={activeAccount} disabled={accounts.loading || Boolean(accounts.error)} onChange={setAccountId}>
          <option value="">Choose payment account</option>{accounts.accounts.map(account => <option key={account.id} value={account.id}>{account.name}</option>)}
        </PartySelect>
        {accounts.loading && <p role="status" className="party-hint">Loading payment accounts…</p>}
        {accounts.error && <p role="alert">{accounts.error} <Button type="button" variant="outline" onClick={accounts.retry}>Retry accounts</Button></p>}
        {!accounts.loading && !accounts.error && !accounts.accounts.length && <p className="party-hint">Add a payment account in Cash & bank first.</p>}
      </>}
      <Input label="Reference (optional)" maxLength={100} value={reference} onChange={event => setReference(event.target.value)} />
      <Input label="Notes (optional)" maxLength={500} value={note} onChange={event => setNote(event.target.value)} />
      {!documentMode && <p className="party-hint">This updates cash/bank and the customer's or supplier's balance. It does not create another sale or expense.</p>}
      <Button type="submit" disabled={cashRequired && (accounts.loading || Boolean(accounts.error) || !accounts.accounts.length)}>
        {documentMode ? 'Save document' : customer ? 'Record receipt' : 'Record payment'}
      </Button>
    </fieldset>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </form>;
}

export function PartyAllocationForm({ contact, payment, documents, locked, onSubmit, moreDocuments, onMore, moreBusy }: {
  contact: PartyContact; payment: PartyPayment; documents: PartyDocument[]; locked: boolean; onSubmit: PartySubmit;
  moreDocuments: boolean; onMore: () => void; moreBusy: boolean;
}) {
  const available = documents.filter(document => !document.voidedAt && BigInt(document.remainingMinor) > 0n);
  const [documentId, setDocumentId] = useState(''), [amount, setAmount] = useState(''), [error, setError] = useState('');
  return <form className="party-form" onSubmit={event => {
    event.preventDefault(); setError('');
    try { onSubmit('ALLOCATE', { partyId: contact.id, paymentId: payment.id, documentId, amountMinor: inventoryMinor(amount) }); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Review the amount.'); }
  }}><p className="party-hint">Available advance: {inventoryMoney(payment.remainingMinor)}. Applying it does not move cash or bank money again.</p>
    <fieldset disabled={locked} className="party-form"><PartySelect label="Unpaid document" required value={documentId} onChange={setDocumentId}>
      <option value="">Choose a document</option>{available.map(document => <option key={document.id} value={document.id}>{documentLabel(document)} · {inventoryMoney(document.remainingMinor)}</option>)}
    </PartySelect>
      {moreDocuments && <Button type="button" variant="outline" disabled={moreBusy} onClick={onMore}>Load older documents</Button>}
      <Input label="Amount to apply (Rs)" inputMode="decimal" required value={amount} onChange={event => setAmount(event.target.value)} />
      <Button type="submit">Apply advance</Button>
    </fieldset>{error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </form>;
}

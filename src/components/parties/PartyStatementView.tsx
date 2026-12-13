import { useState, type ReactNode } from 'react';
import { ArrowLeft, Plus, Pencil, ArchiveRestore, Archive } from 'lucide-react';
import { Button } from '../ui/button';
import { formatPartyAmount } from '../../lib/partyAmounts';
import { formatDisplayDate } from '../../lib/dates';
import { documentLabel } from './PartyMoneyForms';
import type { PartyAction, PartyContact, PartyDocument, PartyPayment, PartyStatement } from '../../types/parties';
export interface PartyModal {
  action: PartyAction; contact?: PartyContact; document?: PartyDocument; payment?: PartyPayment;
}
export function PartyTotals({ amounts, customer }: {
  amounts: { dueMinor: string; advanceMinor: string; overdueMinor: string } | null; customer: boolean;
}) {
  return <section className="sp-financial-summary party-totals" aria-label="Outstanding balances">
    <div className="sp-financial-grid">
      {[{ label: customer ? 'To collect' : 'To pay', value: amounts?.dueMinor },
        { label: 'Unapplied advances', value: amounts?.advanceMinor },
        { label: 'Overdue', value: amounts?.overdueMinor }].map(({ label, value }) => <article className="sp-financial-metric" key={label}>
          <span className="sp-financial-metric__label">{label}</span>
          <strong className="sp-financial-metric__amount num">{value == null ? '—' : formatPartyAmount(value)}</strong>
        </article>)}
    </div>
  </section>;
}

export function PartyStatementView({ statement, readOnly, exporting, onExport, history, locked, moreBusy, onBack, onOpen, onMore, onStockDocument, onAddStock, backLabel }: {
  statement: PartyStatement; history?: ReactNode; readOnly: boolean; exporting: boolean; onExport: () => void; locked: boolean; moreBusy: boolean; onBack: () => void;
  onOpen: (modal: PartyModal) => void; onStockDocument: (id: string) => void; onAddStock: () => void; backLabel: string; onMore: (section: 'documents' | 'payments') => void;
}) {
  const [section, setSection] = useState<'history' | 'documents' | 'payments'>('history');
  const { contact, documents, payments } = statement, customer = contact.kind === 'CUSTOMER';
  const open = (action: PartyAction, document?: PartyDocument, payment?: PartyPayment) => onOpen({ action, contact, document, payment });
  return <>
    <header className="sp-page-header party-heading">
      <div className="sp-page-heading">
        <button type="button" className="party-back" onClick={onBack}><ArrowLeft size={15} />Back to {backLabel}</button>
        <h1 dir="auto">{contact.name}</h1>
        <p className="sp-page-context">{[contact.accountNumber, contact.phone, !contact.active && 'Archived'].filter(Boolean).join(' · ') || (customer ? 'Customer statement' : 'Supplier statement')}</p>
      </div>
      <div className="sp-page-actions"><Button variant="secondary" onClick={onExport} disabled={exporting}>{exporting ? 'Preparing CSV…' : 'Export CSV'}</Button>
        {!readOnly && <><Button variant="outline" disabled={locked || !contact.active} onClick={() => open('EDIT')}><Pencil size={16} />Edit details</Button>
        <Button variant="ghost" disabled={locked} onClick={() => open(contact.active ? 'ARCHIVE' : 'RESTORE')}>{contact.active ? <Archive size={16} /> : <ArchiveRestore size={16} />}{contact.active ? 'Archive' : 'Restore'}</Button>
        <Button disabled={locked || !contact.active} onClick={() => open('PAYMENT')}><Plus size={16} />{customer ? 'Record receipt' : 'Record payment'}</Button></>}
      </div>
    </header>
    {contact.notes && <p className="party-hint">{contact.notes}</p>}
    <PartyTotals amounts={statement.summary} customer={customer} />
    {history && <div className="clarity-segment party-statement-tabs" role="group" aria-label="Statement view">
      <button type="button" aria-pressed={section === 'history'} onClick={() => setSection('history')}>Activity</button>
      <button type="button" aria-pressed={section === 'documents'} onClick={() => setSection('documents')}>{customer ? 'Sales' : 'Bills'}</button>
      <button type="button" aria-pressed={section === 'payments'} onClick={() => setSection('payments')}>Payments &amp; advances</button>
    </div>}
    {history && section === 'history' && history}
    {(!history || section !== 'history') && <div className={history ? 'party-statement-section' : 'party-statement-registers'}>
    {(!history || section === 'documents') && <section className="panel party-section" aria-labelledby="party-document-heading">
      <div className="party-section-heading"><h2 id="party-document-heading">{customer ? 'Sales' : 'Bills'}</h2>{!readOnly && <div className="party-actions">
        <Button disabled={locked || !contact.active} onClick={() => open('DOCUMENT')}><Plus size={16} />{customer ? 'Add credit sale' : 'Add bill'}</Button>
        <Button variant="ghost" size="sm" disabled={locked || !contact.active} onClick={onAddStock}>{customer ? 'Sale with items' : 'Bill with items'}</Button></div>}</div>
      {!documents.length && <p className="party-empty">{customer ? 'No credit sales or opening balance yet.' : 'No supplier bills or opening balance yet.'}</p>}
      <ul className="party-records" aria-label={customer ? 'Sales and opening balances' : 'Bills and opening balances'}>{documents.map(document => <li className="party-record" key={document.id}>
        <div className="party-record-body"><div>{document.stockLinked ? <button type="button" className="party-record-link" dir="auto" onClick={() => onStockDocument(document.id)}>{documentLabel(document)}</button>
          : <strong dir="auto">{documentLabel(document)}</strong>}
          <p>{formatDisplayDate(document.date)}{document.dueDate ? ` · Due ${formatDisplayDate(document.dueDate)}` : ''}</p>
          {document.note && <p dir="auto">{document.note}</p>}{document.voidReason && <p>Cancelled: {document.voidReason}</p>}
        </div><div className="party-record-money"><strong className="num">{formatPartyAmount(document.amountMinor)}</strong>
          <span className="party-record-status" data-state={document.voidedAt ? 'cancelled' : BigInt(document.remainingMinor) === 0n ? 'settled' : 'due'}>{document.voidedAt ? 'Cancelled' : BigInt(document.remainingMinor) === 0n ? 'Paid' : `${formatPartyAmount(document.remainingMinor)} unpaid`}</span>
        </div></div>
        {!readOnly && !document.voidedAt && contact.active && <div className="party-row-actions">
          {BigInt(document.remainingMinor) > 0n && <Button variant="outline" size="sm" disabled={locked} onClick={() => open('PAYMENT', document)}>{customer ? 'Receive payment' : 'Pay bill'}</Button>}
          {(document.stockLinked ? BigInt(document.stockAppliedMinor) > 0n : BigInt(document.remainingMinor) < BigInt(document.amountMinor)) && <Button variant="ghost" size="sm" disabled={locked} onClick={() => open('UNALLOCATE', document)}>Unapply payments</Button>}
          {!document.stockLinked && <Button variant="ghost" size="sm" disabled={locked} onClick={() => open('VOID_DOCUMENT', document)}>Cancel document</Button>}
        </div>}
      </li>)}</ul>
      {statement.documentsMore && <Button variant="outline" disabled={moreBusy} onClick={() => onMore('documents')}>Load older documents</Button>}
    </section>}
    {(!history || section === 'payments') && <section className="panel party-section">
      <div className="party-section-heading"><h2>{customer ? 'Receipts & advances' : 'Payments & advances'}</h2>
      </div>
      {!payments.length && <p className="party-empty">{customer ? 'No receipts or advances yet.' : 'No payments or advances yet.'}</p>}
      <ul className="party-records" aria-label={customer ? 'Receipts and advances' : 'Payments and advances'}>{payments.map(payment => <li className="party-record" key={payment.id}>
        <div className="party-record-body"><div>{payment.stockDocumentId ? <button type="button" className="party-record-link" dir="auto" onClick={() => onStockDocument(payment.stockDocumentId!)}>{payment.reference}</button>
          : <strong dir="auto">{payment.reference || (payment.opening ? 'Opening advance' : customer ? 'Customer receipt' : 'Supplier payment')}</strong>}
          <p>{formatDisplayDate(payment.date)} · {payment.opening ? 'Opening balance' : payment.accountName || 'Payment account unavailable'}</p>
          {payment.note && <p dir="auto">{payment.note}</p>}{payment.voidReason && <p>Cancelled: {payment.voidReason}</p>}
        </div><div className="party-record-money"><strong className="num">{formatPartyAmount(payment.amountMinor)}</strong>
          <span className="party-record-status" data-state={payment.voidedAt ? 'cancelled' : BigInt(payment.remainingMinor) === 0n ? 'settled' : 'advance'}>{payment.voidedAt ? 'Cancelled' : BigInt(payment.remainingMinor) === 0n ? 'Applied' : `${formatPartyAmount(payment.remainingMinor)} advance`}</span>
        </div></div>
        {!readOnly && !payment.voidedAt && contact.active && !payment.stockDocumentId && <div className="party-row-actions">
          {BigInt(payment.remainingMinor) > 0n && <Button variant="outline" size="sm" disabled={locked} onClick={() => open('ALLOCATE', undefined, payment)}>Apply advance</Button>}
          <Button variant="ghost" size="sm" disabled={locked} onClick={() => open('VOID_PAYMENT', undefined, payment)}>Cancel {payment.opening ? 'opening advance' : customer ? 'receipt' : 'payment'}</Button>
        </div>}
      </li>)}</ul>
      {statement.paymentsMore && <Button variant="outline" disabled={moreBusy} onClick={() => onMore('payments')}>Load older {customer ? 'receipts' : 'payments'}</Button>}
    </section>}
    </div>}
  </>;
}

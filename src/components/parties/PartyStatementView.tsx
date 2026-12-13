import { ArrowLeft, Plus, Pencil, ArchiveRestore, Archive } from 'lucide-react';
import { Button } from '../ui/button';
import { inventoryMoney } from '../../lib/inventoryNumbers';
import { formatDisplayDate } from '../../lib/dates';
import { documentLabel } from './PartyMoneyForms';
import type { PartyAction, PartyContact, PartyDocument, PartyPayment, PartyStatement } from '../../types/parties';
export interface PartyModal {
  action: PartyAction; contact?: PartyContact; document?: PartyDocument; payment?: PartyPayment;
}
export function PartyTotals({ amounts, customer, scope }: {
  amounts: { dueMinor: string; advanceMinor: string; overdueMinor: string } | null; customer: boolean; scope: string;
}) {
  return <div className="party-totals" aria-label="Outstanding balances">
    {[{ label: customer ? 'To collect' : 'To pay', value: amounts?.dueMinor },
      { label: customer ? 'Customer advances' : 'Supplier advances', value: amounts?.advanceMinor },
      { label: 'Overdue', value: amounts?.overdueMinor }].map(({ label, value }) => <article className="metric" key={label}>
      <div className="metric-top"><span>{label}</span></div><strong className="metric-amount num">{value == null ? '—' : inventoryMoney(value)}</strong>
      <p className="aq-metric__scope">{scope}</p>
    </article>)}
  </div>;
}
export function PartyStatementView({ statement, locked, moreBusy, onBack, onOpen, onMore }: {
  statement: PartyStatement; locked: boolean; moreBusy: boolean; onBack: () => void;
  onOpen: (modal: PartyModal) => void; onMore: (section: 'documents' | 'payments') => void;
}) {
  const { contact, documents, payments } = statement, customer = contact.kind === 'CUSTOMER';
  const open = (action: PartyAction, document?: PartyDocument, payment?: PartyPayment) => onOpen({ action, contact, document, payment });
  return <>
    <header className="party-heading">
      <div className="party-heading-main"><Button variant="ghost" size="icon" aria-label={customer ? 'Back to customers' : 'Back to suppliers'} onClick={onBack}><ArrowLeft size={20} /></Button>
        <div><h1>{contact.name}</h1><p className="sp-page-subtitle">{[contact.phone, !contact.active && 'Archived'].filter(Boolean).join(' · ') || (customer ? 'Customer statement' : 'Supplier statement')}</p></div>
      </div>
      <div className="party-actions"><Button variant="outline" disabled={locked || !contact.active} onClick={() => open('EDIT')}><Pencil size={16} />Edit details</Button>
        <Button variant="outline" disabled={locked} onClick={() => open(contact.active ? 'ARCHIVE' : 'RESTORE')}>{contact.active ? <Archive size={16} /> : <ArchiveRestore size={16} />}{contact.active ? 'Archive' : 'Restore'}</Button></div>
    </header>
    {contact.notes && <p className="party-hint">{contact.notes}</p>}
    <PartyTotals amounts={statement.summary} customer={customer} scope="Current outstanding balance" />
    <p className="party-hint">Advances stay separate until you apply them to an unpaid document.</p>
    <section className="panel party-section">
      <div className="party-section-heading"><h2>{customer ? 'Credit sales & opening balance' : 'Supplier bills & opening balance'}</h2>
        <Button disabled={locked || !contact.active} onClick={() => open('DOCUMENT')}><Plus size={16} />{customer ? 'Add credit sale' : 'Add bill'}</Button></div>
      {!documents.length && <p className="party-empty">{customer ? 'No credit sales or opening balance yet.' : 'No supplier bills or opening balance yet.'}</p>}
      <ul className="party-records">{documents.map(document => <li className="party-record" key={document.id}>
        <div className="party-record-body"><div><strong>{documentLabel(document)}</strong>
          <p>{formatDisplayDate(document.date)}{document.dueDate ? ` · Due ${formatDisplayDate(document.dueDate)}` : ''}</p>
          {document.note && <p>{document.note}</p>}{document.voidReason && <p>Cancelled: {document.voidReason}</p>}
          {document.lines?.map((line, index) => <p key={index}>{line.name} · {line.quantity} {line.unit} · {inventoryMoney(line.totalMinor)}</p>)}
        </div><div className="party-record-money"><strong className="num">{inventoryMoney(document.amountMinor)}</strong>
          <span className={`status-badge ${document.voidedAt ? 'voided' : ''}`}>{document.voidedAt ? 'Cancelled' : BigInt(document.remainingMinor) === 0n ? 'Paid' : `${inventoryMoney(document.remainingMinor)} unpaid`}</span>
        </div></div>
        {!document.voidedAt && contact.active && <div className="party-row-actions">
          {BigInt(document.remainingMinor) > 0n && <Button variant="outline" size="sm" disabled={locked} onClick={() => open('PAYMENT', document)}>{customer ? 'Receive payment' : 'Pay bill'}</Button>}
          {BigInt(document.remainingMinor) < BigInt(document.amountMinor) && <Button variant="ghost" size="sm" disabled={locked} onClick={() => open('UNALLOCATE', document)}>Unapply payments</Button>}
          <Button variant="ghost" size="sm" disabled={locked} onClick={() => open('VOID_DOCUMENT', document)}>Cancel document</Button>
        </div>}
      </li>)}</ul>
      {statement.documentsMore && <Button variant="outline" disabled={moreBusy} onClick={() => onMore('documents')}>Load older documents</Button>}
    </section>
    <section className="panel party-section">
      <div className="party-section-heading"><h2>{customer ? 'Receipts & advances' : 'Payments & advances'}</h2>
        <Button disabled={locked || !contact.active} onClick={() => open('PAYMENT')}><Plus size={16} />{customer ? 'Record receipt' : 'Record payment'}</Button></div>
      {!payments.length && <p className="party-empty">{customer ? 'No receipts or advances yet.' : 'No payments or advances yet.'}</p>}
      <ul className="party-records">{payments.map(payment => <li className="party-record" key={payment.id}>
        <div className="party-record-body"><div><strong>{payment.reference || (payment.opening ? 'Opening advance' : customer ? 'Customer receipt' : 'Supplier payment')}</strong>
          <p>{formatDisplayDate(payment.date)} · {payment.opening ? 'Opening balance · no cash movement' : payment.accountName || 'Payment account unavailable'}</p>
          {payment.note && <p>{payment.note}</p>}{payment.voidReason && <p>Cancelled: {payment.voidReason}</p>}
        </div><div className="party-record-money"><strong className="num">{inventoryMoney(payment.amountMinor)}</strong>
          <span className={`status-badge ${payment.voidedAt ? 'voided' : ''}`}>{payment.voidedAt ? 'Cancelled' : BigInt(payment.remainingMinor) === 0n ? 'Applied' : `${inventoryMoney(payment.remainingMinor)} advance`}</span>
        </div></div>
        {!payment.voidedAt && contact.active && <div className="party-row-actions">
          {BigInt(payment.remainingMinor) > 0n && <Button variant="outline" size="sm" disabled={locked} onClick={() => open('ALLOCATE', undefined, payment)}>Apply advance</Button>}
          <Button variant="ghost" size="sm" disabled={locked} onClick={() => open('VOID_PAYMENT', undefined, payment)}>Cancel {payment.opening ? 'opening advance' : customer ? 'receipt' : 'payment'}</Button>
        </div>}
      </li>)}</ul>
      {statement.paymentsMore && <Button variant="outline" disabled={moreBusy} onClick={() => onMore('payments')}>Load older {customer ? 'receipts' : 'payments'}</Button>}
    </section>
    <p className="party-hint">Balances include all active documents and payments. History loads in pages; cancelled records stay visible.</p>
  </>;
}

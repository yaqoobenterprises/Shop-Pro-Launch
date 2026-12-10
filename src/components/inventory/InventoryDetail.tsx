import { useEffect, useState } from 'react';
import { getKarachiBusinessDate, formatDisplayDate } from '../../lib/dates';
import { displayInventoryQuantity, inventoryMoney } from '../../lib/inventoryAmounts';
import { formatPaisa } from '../../lib/money';
import { loadInventoryDetail, recordInventoryPayment, type InventoryCatalog, type InventoryDocument } from '../../services/inventoryService';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { documentLabels, PaymentAccountSelect } from './InventoryDocumentForm';
import { useInventoryPosting } from './useInventoryPosting';

export function InventoryDetail({ shop, record, catalog, canWrite, onClose, onPaid }: {
  shop: string; record: InventoryDocument; catalog: InventoryCatalog; canWrite: boolean;
  onClose: () => void; onPaid: () => void;
}) {
  const today = getKarachiBusinessDate();
  const [detail, setDetail] = useState<Awaited<ReturnType<typeof loadInventoryDetail>>>();
  const [issue, setIssue] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [paying, setPaying] = useState(false);
  const [account, setAccount] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today);
  const [validation, setValidation] = useState('');
  const { pending, busy, error, submit } = useInventoryPosting<{ account: string; date: string; amount: number }>(
    `inventory:${shop}:payment:${record.id}`,
    (key, input) => recordInventoryPayment(shop, key, record.id, input.account, input.date, input.amount),
    () => { setPaying(false); setAmount(''); setAttempt(value => value + 1); onPaid(); },
  );
  useEffect(() => {
    let active = true;
    setIssue('');
    void loadInventoryDetail(shop, record.id).then(result => { if (active) setDetail(result); })
      .catch(failure => { if (active) setIssue(failure instanceof Error ? failure.message : 'Could not load document details.'); });
    return () => { active = false; };
  }, [shop, record.id, attempt]);

  const trade = record.kind === 'sale' || record.kind === 'purchase';
  const contact = catalog.parties.find(party => party.id === record.party_id);
  const settleLabel = record.kind === 'sale' ? 'Record receipt' : 'Record payment';

  return <Modal isOpen isBusy={busy} onClose={onClose} title={`${documentLabels[record.kind]} #${record.document_number}`} maxWidth="3xl">
    <div className="inventory-form">
      <p className="text-sm text-secondary">{formatDisplayDate(record.business_date)}{contact ? ` · ${contact.name}` : ''}
        {record.reference ? ` · ${record.reference}` : ''}</p>
      {record.note && <p className="whitespace-pre-wrap">{record.note}</p>}
      {trade && <div className="inventory-totals">
        <span>Total <strong>{formatPaisa(record.total_paisa)}</strong></span>
        <span>Paid <strong>{formatPaisa(record.paid_paisa)}</strong></span>
        <span>Outstanding <strong>{formatPaisa(record.due_paisa)}</strong></span>
        {record.due_date && <span>Due date <strong>{formatDisplayDate(record.due_date)}</strong></span>}
      </div>}
      {record.kind === 'sale' && <div className="inventory-totals">
        <span>Stock cost <strong>{formatPaisa(record.cogs_paisa)}</strong></span>
        <span>Sales less stock cost <strong>{formatPaisa(record.total_paisa - record.cogs_paisa)}</strong></span>
      </div>}
      {issue && <div role="alert" className="inventory-error">{issue} <Button type="button" variant="secondary" onClick={() => setAttempt(value => value + 1)}>Retry details</Button></div>}
      {!detail && !issue && <p role="status">Loading document details…</p>}
      {detail && <>
        <section aria-label="Document lines" className="inventory-form">
          <h3>Item lines</h3>
          <ul className="inventory-history">{detail.lines.map(line => <li key={line.id}>
            <span>{line.item_name}<small>{displayInventoryQuantity(line.quantity)} {line.item_unit}</small></span>
            {record.kind !== 'count' && <strong>{formatPaisa(line.total_paisa)}</strong>}
          </li>)}</ul>
        </section>
        {detail.movements.length > 0 && <section className="inventory-form">
          <h3>Stock movements</h3>
          <ul className="inventory-history">{detail.movements.map(move => <li key={move.id}>
            <span>{catalog.items.find(item => item.id === move.item_id)?.name || 'Stock item'}<small>{move.quantity_change.startsWith('-') ? '' : '+'}{displayInventoryQuantity(move.quantity_change)} {catalog.items.find(item => item.id === move.item_id)?.unit || 'units'}</small></span>
            <strong>{formatPaisa(move.value_change_paisa)}</strong>
          </li>)}</ul>
          {detail.movements.length === 100 && <p className="text-sm text-secondary">Showing up to 100 movements.</p>}
        </section>}
        {detail.payments.length > 0 && <section className="inventory-form">
          <h3>{record.kind === 'sale' ? 'Receipts' : 'Payments'}</h3>
          <ul className="inventory-history">{detail.payments.map(payment => <li key={payment.id}>
            <span>{payment.payment_accounts?.name || 'Payment account'}<small>{formatDisplayDate(payment.business_date)}</small></span>
            <strong>{formatPaisa(payment.amount_paisa)}</strong>
          </li>)}</ul>
          {detail.payments.length === 100 && <p className="text-sm text-secondary">Showing the latest 100 payments.</p>}
        </section>}
      </>}
      {canWrite && (pending || paying) && <form className="inventory-form" onSubmit={event => {
        event.preventDefault();
        if (pending) { void submit(); return; }
        const minor = inventoryMoney(amount);
        if (!minor || minor > record.due_paisa || !account) {
          setValidation('Choose an account and enter an amount within the outstanding balance.');
          return;
        }
        setValidation('');
        void submit({ account, date, amount: minor });
      }}>
        {pending ? <p>Retry the {formatPaisa(pending.input.amount)} payment using the original posting reference.</p>
          : <div className="inventory-fields">
            <label className="settings-field">Amount<input required inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} /></label>
            <label className="settings-field">Account<PaymentAccountSelect value={account} catalog={catalog} onChange={setAccount} /></label>
            <label className="settings-field">Payment date<input required type="date" min={record.business_date} max={today} value={date} onChange={e => setDate(e.target.value)} /></label>
          </div>}
        {(error || validation) && <p className="inventory-error" role="alert">{error || validation}</p>}
        <div className="inventory-actions">
          {!pending && <Button type="button" variant="ghost" onClick={() => setPaying(false)}>Cancel payment</Button>}
          <Button type="submit" isLoading={busy}>{pending ? 'Retry payment' : settleLabel}</Button>
        </div>
      </form>}
      {canWrite && !paying && !pending && record.due_paisa > 0 && <div className="inventory-actions">
        <Button onClick={() => setPaying(true)}>{settleLabel}</Button>
      </div>}
    </div>
  </Modal>;
}

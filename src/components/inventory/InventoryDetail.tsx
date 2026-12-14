import { useEffect, useState } from 'react';
import { getKarachiBusinessDate, formatDisplayDate } from '../../lib/dates';
import { displayInventoryQuantity, inventoryMoney } from '../../lib/inventoryAmounts';
import { formatPaisa } from '../../lib/money';
import { loadInventoryDetail, recordInventoryPayment, type InventoryCatalog, type InventoryDocument } from '../../services/inventoryService';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { documentLabels, InventoryDocumentForm, PaymentAccountSelect } from './InventoryDocumentForm';
import { useInventoryPosting } from './useInventoryPosting';
import { InventoryReversalDialog, type ReversalTarget } from './InventoryReversalDialog';

export function InventoryDetail({ shop, initialRecord, catalog, canWrite, onClose, onChanged }: {
  shop: string; initialRecord: InventoryDocument; catalog: InventoryCatalog; canWrite: boolean;
  onClose: () => void; onChanged: (message: string) => void;
}) {
  const today = getKarachiBusinessDate();
  const [detail, setDetail] = useState<Awaited<ReturnType<typeof loadInventoryDetail>>>();
  const record = detail?.document ?? initialRecord;
  const [issue, setIssue] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [paying, setPaying] = useState(false);
  const [account, setAccount] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today);
  const [validation, setValidation] = useState('');
  const [correcting,setCorrecting]=useState(false);
  const [reversal, setReversal] = useState<ReversalTarget | null>(null);
  const reload = () => {
    setDetail(undefined);
    setIssue('');
    setAttempt(value => value + 1);
  };
  const { pending, busy, error, submit } = useInventoryPosting<{ account: string; date: string; amount: number }>(
    `inventory:${shop}:payment:${record.id}`,
    (key, input) => recordInventoryPayment(shop, key, record.id, input.account, input.date, input.amount),
    () => { setPaying(false); setAmount(''); reload(); onChanged('Payment posted'); },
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
  const isSale = record.kind === 'sale';
  const settleLabel = isSale ? 'Record receipt' : 'Record payment';

  const reversedPayments = new Set(detail?.payments.map(payment => payment.reverses_payment_id));
  const earliestPaymentDate = detail?.payments.find(payment => payment.reverses_payment_id)?.business_date || record.business_date;
  const canReverse = detail && canWrite && trade && !record.reversal_id && !paying && !pending;

  if(correcting&&detail)return <InventoryDocumentForm shop={shop} catalog={catalog} kind={record.kind} correction={{document:record,lines:detail.lines.map(line=>({...line,...(catalog.items.find(item=>item.id===line.item_id)?.kind==='service'?{materials_used:detail.movements.filter(m=>m.line_id===line.id&&!m.reverses_movement_id&&m.quantity_change.startsWith('-')).map(m=>({item_id:m.item_id,quantity:m.quantity_change.slice(1)}))}: {})}))}} defaults={{date:getKarachiBusinessDate(),accountId:detail.payments.find(p=>!p.reverses_payment_id)?.account_id}} onClose={()=>setCorrecting(false)} onCatalogChanged={reload} onPosted={()=>{setCorrecting(false);onChanged('Correction saved');onClose();}}/>;
  return <><Modal isOpen isBusy={busy || Boolean(reversal)} onClose={onClose} title={`${documentLabels[record.kind]} #${record.document_number}`} maxWidth="3xl">
    <div className="inventory-form">
      <p className="text-sm text-secondary">{formatDisplayDate(record.business_date)}{contact ? ` · ${contact.name}` : ''}
        {record.reference ? ` · ${record.reference}` : ''}</p>
      {record.note && <p className="whitespace-pre-wrap">{record.note}</p>}
      {record.reversal_id && <div className="inventory-totals">
        <span>Reversed{record.reversed_on ? ` on ${formatDisplayDate(record.reversed_on)}` : ''}
          <strong className="whitespace-pre-wrap">{record.reversal_reason}</strong></span>
      </div>}
      {detail && trade && <div className="inventory-totals">
        <span>{record.reversal_id ? 'Original total' : 'Total'} <strong>{formatPaisa(record.total_paisa)}</strong></span>
        <span>Net paid <strong>{formatPaisa(record.paid_paisa)}</strong></span>
        <span>Outstanding <strong>{formatPaisa(record.due_paisa)}</strong></span>
        {record.due_date && !record.reversal_id && <span>Due date <strong>{formatDisplayDate(record.due_date)}</strong></span>}
      </div>}
      {record.kind === 'sale' && <div className="inventory-totals">
        <span>{record.reversal_id ? 'Original stock cost' : 'Stock cost'} <strong>{formatPaisa(record.cogs_paisa)}</strong></span>
        <span>{record.reversal_id ? 'Original sales less stock cost' : 'Sales less stock cost'} <strong>{formatPaisa(record.total_paisa - record.cogs_paisa)}</strong></span>
      </div>}
      {issue && <div role="alert" className="inventory-error">{issue} <Button type="button" variant="secondary" onClick={reload}>Retry details</Button></div>}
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
            <span>{catalog.items.find(item => item.id === move.item_id)?.name || 'Stock item'}{move.reverses_movement_id ? ' · Reversal' : ''}<small>{move.quantity_change.startsWith('-') ? '' : '+'}{displayInventoryQuantity(move.quantity_change)} {catalog.items.find(item => item.id === move.item_id)?.unit || 'units'}</small></span>
            <strong>{formatPaisa(move.value_change_paisa)}</strong>
          </li>)}</ul>
          {detail.movements.length === 100 && <p className="text-sm text-secondary">Showing up to 100 movements.</p>}
        </section>}
        {detail.payments.length > 0 && <section className="inventory-form">
          <h3>{isSale ? 'Receipts' : 'Payments'}</h3>
          <ul className="inventory-history">{detail.payments.map(payment => {
            const name = payment.payment_accounts?.name || 'Original account';
            const isReversal = Boolean(payment.reverses_payment_id);
            return <li key={payment.id}>
              <span>{name}{isReversal ? ' · Reversal' : reversedPayments.has(payment.id) ? ' · Reversed' : ''}
                <small>{formatDisplayDate(payment.business_date)}</small>
                {payment.reversal_reason && <small className="whitespace-pre-wrap">{payment.reversal_reason}</small>}</span>
              <div className="grid justify-items-end">
                <strong>{formatPaisa(isReversal ? -payment.amount_paisa : payment.amount_paisa)}</strong>
                {canReverse && record.party_id && !isReversal && !reversedPayments.has(payment.id) &&
                  <Button variant="ghost" size="sm" onClick={() => setReversal({ kind: 'payment', record: payment, accountName: name })}>
                    {isSale ? 'Reverse receipt' : 'Reverse payment'}
                  </Button>}
              </div>
            </li>;
          })}</ul>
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
            <label className="settings-field">Payment date<input required type="date" min={earliestPaymentDate} max={today} value={date} onChange={e => setDate(e.target.value)} /></label>
          </div>}
        {(error || validation) && <p className="inventory-error" role="alert">{error || validation}</p>}
        <div className="inventory-actions">
          {!pending && <Button type="button" variant="ghost" onClick={() => setPaying(false)}>Cancel payment</Button>}
          <Button type="submit" isLoading={busy}>{pending ? 'Retry payment' : settleLabel}</Button>
        </div>
      </form>}
      {canReverse && <div className="inventory-actions">
        <Button variant="secondary" onClick={()=>setCorrecting(true)}>Correct {isSale?'sale':'purchase'}</Button>
        <Button variant="ghost" onClick={() => setReversal({ kind: 'document', record })}>
          {isSale ? 'Reverse sale' : 'Reverse purchase bill'}
        </Button>
        {record.due_paisa > 0 && <Button onClick={() => setPaying(true)}>{settleLabel}</Button>}
      </div>}
    </div>
  </Modal>
  {reversal && <InventoryReversalDialog shop={shop} target={reversal} isSale={isSale}
    onClose={() => setReversal(null)} onReversed={message => {
      setReversal(null);
      reload();
      onChanged(message);
    }} />}
  </>;
}

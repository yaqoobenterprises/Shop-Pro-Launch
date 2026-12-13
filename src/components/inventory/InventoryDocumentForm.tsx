import { useState, type FormEvent } from 'react';
import { formatDisplayDate, getKarachiBusinessDate } from '../../lib/dates';
import { minorUnitsToDecimal } from '../../lib/decimalMoney';
import { inventoryLineAmount, inventoryMoney, inventoryQuantity } from '../../lib/inventoryAmounts';
import { formatPaisa } from '../../lib/money';
import { recordInventoryDocument, type InventoryCatalog, type InventoryDocumentInput, type InventoryKind } from '../../services/inventoryService';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { Select } from '../common/Select';
import { InventoryPartyForm } from './InventoryCatalogForms';
import { useInventoryPosting } from './useInventoryPosting';

export const documentLabels: Record<InventoryKind, string> = {
  sale: 'Sale', purchase: 'Purchase bill', opening: 'Opening stock', count: 'Stock count', use: 'Stock use',
};

const newLine = () => ({ key: crypto.randomUUID(), item: '', quantity: '', price: '' });

export function InventoryDocumentForm({ shop, kind, catalog, onClose, onPosted, onContactSaved, fixedPartyId }: {
  shop: string; kind: InventoryKind; catalog: InventoryCatalog; onClose: () => void; onPosted: () => void; onContactSaved: () => void; fixedPartyId?: string;
}) {
  const today = getKarachiBusinessDate();
  const [businessDate, setBusinessDate] = useState(today);
  const [dueDate, setDueDate] = useState('');
  const [partyId, setPartyId] = useState(fixedPartyId || '');
  const [accountId, setAccountId] = useState('');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [addingContact, setAddingContact] = useState(false);
  const [paid, setPaid] = useState('');
  const [lines, setLines] = useState(() => [newLine()]);
  const [invalid, setInvalid] = useState('');
  const { pending, busy, error, submit } = useInventoryPosting<InventoryDocumentInput>(
    `inventory:${shop}:document:${kind}`, (key, input) => recordInventoryDocument(shop, key, input), onPosted,
  );
  const usingStock = kind === 'use';
  const trade = kind === 'sale' || kind === 'purchase';
  const partyKind = kind === 'sale' ? 'customer' : 'vendor';
  const items = catalog.items.filter(item => item.kind === 'stock' || kind === 'sale');
  const parties = catalog.parties.filter(party => party.kind === partyKind && party.active !== false);
  const priceTitle = kind === 'sale' ? 'Sale price per unit' : 'Cost per unit';
  const parsed = lines.map(line => {
    const quantity = inventoryQuantity(line.quantity);
    const price = usingStock || kind === 'count' && !line.price.trim() ? 0 : inventoryMoney(line.price);
    const lineTotal = quantity === null || price === null ? null : inventoryLineAmount(quantity, price);
    return { quantity, price, lineTotal };
  });
  const total = parsed.reduce((sum, line) => sum + (line.lineTotal ?? 0), 0);
  const totalKnown = parsed.every(line => line.lineTotal !== null);
  const paidAmount = paid.trim() ? inventoryMoney(paid) : 0;
  const dueAmount = paidAmount === null ? 0 : total - paidAmount;
  const updateLine = (key: string, patch: Partial<ReturnType<typeof newLine>>) =>
    setLines(rows => rows.map(row => row.key === key ? { ...row, ...patch } : row));

  const submitForm = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) { void submit(); return; }
    const distinct = new Set(lines.map(line => line.item)).size === lines.length;
    if (!distinct || !totalKnown || !Number.isSafeInteger(total) || total > 99_999_999_999_999 ||
        lines.some((line, i) => !line.item || (kind !== 'count' && !parsed[i].quantity))) {
      setInvalid('Choose each item once and enter valid quantities and prices.');
      return;
    }
    if ((kind === 'count' || usingStock) && !note.trim()) {
      setInvalid('Enter a reason for the stock movement.');
      return;
    }
    if (trade && (paidAmount === null || total <= 0 || dueAmount < 0 || (paidAmount > 0 && !accountId) || (dueAmount > 0 && !partyId))) {
      setInvalid('Enter a positive total. Choose an account for the amount paid and a contact for any outstanding balance.');
      return;
    }
    setInvalid('');
    void submit({
      kind, business_date: businessDate, due_date: trade && dueAmount > 0 ? dueDate || null : null,
      party_id: trade ? partyId || null : null, reference, note,
      paid_paisa: trade ? paidAmount ?? 0 : 0, account_id: trade && paidAmount ? accountId : null,
      lines: lines.map((line, i) => ({ item_id: line.item, quantity: line.quantity.trim(), unit_price_paisa: parsed[i].price ?? 0 })),
    });
  };

  return <Modal isOpen isBusy={busy} onClose={onClose} title={documentLabels[kind]} maxWidth="3xl">
    <form className="inventory-form" onSubmit={submitForm}>
      {pending ? <p>Retry the {documentLabels[kind].toLowerCase()} dated {formatDisplayDate(pending.input.business_date)} with {pending.input.lines.length} item lines using the original posting reference.</p>
        : <fieldset disabled={busy} className="inventory-form">
        <div className="inventory-fields">
          <label className="settings-field">Business date<input type="date" value={businessDate} max={today} onChange={e => setBusinessDate(e.target.value)} required /></label>
          {trade && <div>
            <label className="settings-field">{kind === 'sale' ? 'Customer' : 'Supplier'}
              <Select value={partyId} disabled={Boolean(fixedPartyId)} onChange={e => setPartyId(e.target.value)}>
                <option value="">{parties.length ? 'Choose contact' : 'No contacts yet'}</option>
                {parties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            </label>
            {!fixedPartyId && <button type="button" className="min-h-10 text-sm font-semibold text-primary" onClick={() => setAddingContact(true)}>Add {kind === 'sale' ? 'customer' : 'supplier'}</button>}
          </div>}
        </div>
        {kind === 'opening' && <p className="text-sm text-secondary">Enter the quantity physically on hand and what each unit originally cost.</p>}
        {kind === 'count' && <p className="text-sm text-secondary">Enter the quantity you counted. Increases use the current average cost. Enter a cost for items previously at zero stock.</p>}
        {lines.map(row => {
          const selected = items.find(item => item.id === row.item);
          return <div className="inventory-line" key={row.key}>
            <label className="settings-field">Item
              <Select value={row.item} onChange={e => updateLine(row.key, { item: e.target.value })}>
                <option value="">Choose item</option>
                {items.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </Select>
            </label>
            <label className="settings-field">{kind === 'count' ? 'Counted quantity' : 'Quantity'}{selected ? ` (${selected.unit})` : ''}
              <input inputMode="decimal" value={row.quantity} onChange={e => updateLine(row.key, { quantity: e.target.value })} required />
            </label>
            {!usingStock && (kind !== 'count' || selected && Number(selected.quantity) === 0) && <label className="settings-field">{priceTitle}<input inputMode="decimal" value={row.price}
              onChange={e => updateLine(row.key, { price: e.target.value })} required /></label>}
            {lines.length > 1 && <Button type="button" variant="ghost" onClick={() => setLines(current => current.filter(line => line.key !== row.key))}>Remove</Button>}
          </div>;
        })}
        <Button type="button" variant="secondary" className="justify-self-start" disabled={lines.length === 50}
          onClick={() => setLines(rows => [...rows, newLine()])}>Add line</Button>
        {trade && <div className="inventory-fields">
          <div>
            <label className="settings-field">Amount paid now<input inputMode="decimal" placeholder="0.00" value={paid} onChange={e => setPaid(e.target.value)} /></label>
            <button type="button" className="min-h-10 text-sm font-semibold text-primary" disabled={!totalKnown || total <= 0 || !Number.isSafeInteger(total)}
              onClick={() => setPaid(minorUnitsToDecimal(total))}>Use full amount</button>
          </div>
          {Boolean(paidAmount) && <label className="settings-field">Payment account<PaymentAccountSelect catalog={catalog} value={accountId} onChange={setAccountId} /></label>}
        </div>}
        {kind === 'count' || usingStock ? <label className="settings-field">{usingStock ? 'Reason for stock use' : 'Reason for adjustment'}
          <textarea rows={2} value={note} maxLength={500} onChange={e => setNote(e.target.value)} required />
        </label> : <details className="inventory-optional">
          <summary>{trade ? 'Reference, due date & note' : 'Add a note'}</summary>
          <div className="inventory-fields">
            {trade && <label className="settings-field">Reference<input value={reference} maxLength={120} onChange={e => setReference(e.target.value)} /></label>}
            {trade && <label className="settings-field">Due date<input type="date" min={businessDate} value={dueDate}
              onChange={e => setDueDate(e.target.value)} disabled={!totalKnown || dueAmount <= 0} /></label>}
          </div>
          <label className="settings-field">Note<textarea rows={2} value={note} maxLength={500} onChange={e => setNote(e.target.value)} /></label>
        </details>}
        {kind !== 'count' && !usingStock && totalKnown && Number.isSafeInteger(total) && <div className="inventory-totals" aria-live="polite">
          <span>{kind === 'opening' ? 'Opening stock value' : 'Total'} <strong>{formatPaisa(total)}</strong></span>
          {trade && paidAmount !== null && dueAmount >= 0 && <span>Outstanding <strong>{formatPaisa(dueAmount)}</strong></span>}
        </div>}
      </fieldset>}
      {(error || invalid) && <p role="alert" className="inventory-error">{error || invalid}</p>}
      <div className="inventory-actions">
        <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>Close</Button>
        <Button type="submit" isLoading={busy} disabled={!items.length && !pending}>{pending ? 'Retry posting' : `Post ${documentLabels[kind].toLowerCase()}`}</Button>
      </div>
    </form>
    {addingContact && <InventoryPartyForm shop={shop} kind={partyKind} onClose={() => setAddingContact(false)}
      onSaved={() => { setAddingContact(false); onContactSaved(); }} />}
  </Modal>;
}

export function PaymentAccountSelect({ catalog, value, onChange }: { catalog: InventoryCatalog; value: string; onChange: (id: string) => void }) {
  return <Select value={value} onChange={event => onChange(event.target.value)}>
    <option value="">Choose account</option>{catalog.accounts.map(account => <option key={account.id} value={account.id}>{account.name}</option>)}
  </Select>;
}

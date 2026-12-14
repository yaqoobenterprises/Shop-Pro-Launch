import { useState, type FormEvent } from 'react';
import { formatDisplayDate, getKarachiBusinessDate } from '../../lib/dates';
import { displayInventoryQuantity, inventoryLineAmount, inventoryMoney, inventoryQuantity } from '../../lib/inventoryAmounts';
import { formatPaisa } from '../../lib/money';
import { recordInventoryDocument, type InventoryCatalog, type InventoryDocumentInput, type InventoryKind } from '../../services/inventoryService';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { Select } from '../common/Select';
import { InventoryItemForm, InventoryPartyForm } from './InventoryCatalogForms';
import { ServiceMaterialFields, type MaterialRow } from './ServiceMaterialFields';
import { useInventoryPosting } from './useInventoryPosting';

export const documentLabels: Record<InventoryKind, string> = {
  sale: 'Sale', purchase: 'Purchase bill', opening: 'Opening stock', count: 'Stock count', use: 'Stock use',
};

export type InventoryEntryDefaults = { date: string; accountId?: string };
type EntryLine = { key: string; item: string; quantity: string; price: string; actual?: MaterialRow[]; pack?: boolean };
const newLine = (): EntryLine => ({ key: crypto.randomUUID(), item: '', quantity: '1', price: '' });

export function InventoryDocumentForm({ shop, kind, catalog, onClose, onPosted, onCatalogChanged, inline, defaults, correction }: {
  shop: string; kind: InventoryKind; catalog: InventoryCatalog; onClose: () => void; onPosted: () => void;
  onCatalogChanged: () => void; inline?: boolean; defaults?: InventoryEntryDefaults; correction?: {document: import("../../services/inventoryService").InventoryDocument; lines: import("../../services/inventoryService").InventoryLine[]};
}) {
  const today = getKarachiBusinessDate();
  const [businessDate, setBusinessDate] = useState(defaults?.date || today);
  const [dueDate, setDueDate] = useState('');
  const [partyId, setPartyId] = useState(correction?.document.party_id || '');
  const [accountChoice, setAccountChoice] = useState(() => defaults?.accountId || localStorage.getItem(`shop-pro:last-account:${shop}`) || '');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [setup, setSetup] = useState<"item" | "contact" | null>(null);
  const [payment, setPayment] = useState<'full' | 'part' | 'credit'>(correction ? correction.document.paid_paisa===0?'credit':correction.document.paid_paisa<correction.document.total_paisa?'part':'full' : 'full');
  const [paid, setPaid] = useState(correction ? String(correction.document.paid_paisa/100) : '');
  const [lines, setLines] = useState(() => correction ? correction.lines.map(line=>({...newLine(),item:line.item_id||"",quantity:line.quantity,price:String(line.unit_price_paisa/100),actual:line.materials_used?.length?line.materials_used.map(material=>({...material,key:crypto.randomUUID()})):undefined})) : [newLine()]);
  const [correctionReason,setCorrectionReason]=useState('');
  const [invalid, setInvalid] = useState('');
  const trade = kind === 'sale' || kind === 'purchase';
  const { pending, busy, error, submit } = useInventoryPosting<InventoryDocumentInput>(
    `inventory:${shop}:document:${kind}`, (key, input) => recordInventoryDocument(shop, key, input), onPosted,
  );
  const partyKind = kind === 'sale' ? 'customer' : 'vendor';
  const items = catalog.items.filter(item => item.kind === 'stock' || kind === 'sale');
  const parties = catalog.parties.filter(party => party.kind === partyKind);
  const accountId = catalog.accounts.find(account=>account.id===accountChoice)?.id || catalog.accounts.find(account=>account.type==='CASH')?.id || catalog.accounts.find(account=>account.is_default)?.id || catalog.accounts[0]?.id || '';
  const priceTitle = kind === 'sale' ? 'Price per unit' : 'Cost per unit';
  const parsed = lines.map(line => {
    const unitQty = inventoryQuantity(line.quantity);
    const factor = line.pack ? inventoryQuantity(items.find(item=>item.id===line.item)?.purchase_factor || '1') : 10000n;
    const quantity = unitQty !== null && factor !== null && (unitQty*factor)%10000n===0n ? unitQty*factor/10000n : null;
    const price = (kind === 'count' || kind === 'use') && !line.price.trim() ? 0 : inventoryMoney(line.price);
    const lineTotal = unitQty === null || price === null ? null : inventoryLineAmount(unitQty, price);
    return { quantity, price, lineTotal };
  });
  const total = parsed.reduce((sum, line) => sum + (line.lineTotal ?? 0), 0);
  const totalKnown = parsed.every(line => line.lineTotal !== null) && Number.isSafeInteger(total) && total <= 99_999_999_999_999;
  const paidAmount = payment === 'full' ? total : payment === 'credit' ? 0 : inventoryMoney(paid);
  const dueAmount = paidAmount === null ? 0 : total - paidAmount;
  const updateLine = (key: string, patch: Partial<EntryLine>) =>
    setLines(rows => rows.map(row => row.key === key ? { ...row, ...patch } : row));

  const submitForm = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) { void submit(); return; }
    if(correction && !correctionReason.trim()){setInvalid('Enter a correction reason.');return;}
    const distinct = new Set(lines.map(line => line.item)).size === lines.length;
    if (!distinct || !totalKnown || lines.some((line, i) => !line.item || (kind !== 'count' && !parsed[i].quantity))) {
      setInvalid('Choose each item once and enter valid quantities and prices.');
      return;
    }
    if(lines.some((line,i)=>line.pack && (BigInt(parsed[i].price||0)*10000n)%inventoryQuantity(items.find(item=>item.id===line.item)?.purchase_factor||'1')! !== 0n)) {
      setInvalid('Pack price must divide into whole paisa per base unit. Choose a smaller purchase unit.'); return;
    }
    if(lines.some((line,i)=>!line.actual && catalog.components.filter(c=>c.service_id===line.item).some(c=>((inventoryQuantity(c.quantity)||0n)*(parsed[i].quantity||0n))%10000n!==0n))) {
      setInvalid('Material usage needs a smaller base unit. Edit the service preset or enter actual usage.');return;
    }
    if (kind === 'purchase' && parsed.some(line => !line.price)) {
      setInvalid('Enter the cost per unit for each item.');
      return;
    }
    if (lines.some(line => line.actual && (!line.actual.length || line.actual.some(material =>
      !material.item_id || !inventoryQuantity(material.quantity))))) {
      setInvalid('Choose each material and enter a positive quantity used with up to four decimal places.');
      return;
    }
    if ((kind === 'count' || kind === 'use') && !note.trim()) {
      setInvalid('Enter the reason for this count correction.');
      return;
    }
    if (trade && (paidAmount === null || total <= 0 || (payment === 'part' && (paidAmount <= 0 || dueAmount <= 0)))) {
      setInvalid('Enter a positive total. A part payment must be greater than zero and less than the total.');
      return;
    }
    if (trade && ((payment !== 'credit' && !catalog.accounts.some(account => account.id === accountId))
      || (dueAmount > 0 && !parties.some(party => party.id === partyId)))) {
      setInvalid('Choose an account for money paid now and a contact for any outstanding balance.');
      return;
    }
    setInvalid('');
    if(accountId) localStorage.setItem(`shop-pro:last-account:${shop}`,accountId);
    void submit({
      ...(correction ? {correction:{document_id:correction.document.id,payment_revision:correction.document.payment_revision,reason:correctionReason}} : {}),
      kind, business_date: businessDate, due_date: trade && dueAmount > 0 ? dueDate || null : null,
      party_id: trade ? partyId || null : null, reference, note,
      paid_paisa: trade ? paidAmount ?? 0 : 0, account_id: trade && paidAmount ? accountId : null,
      lines: lines.map((line, i) => ({
        item_id: line.item, quantity: displayInventoryQuantity(`${parsed[i].quantity! / 10000n}.${(parsed[i].quantity! % 10000n).toString().padStart(4,'0')}`), unit_price_paisa: line.pack ? Math.round((parsed[i].price || 0) / Number(items.find(item=>item.id===line.item)?.purchase_factor || '1')) : parsed[i].price ?? 0,
        ...(line.actual && { materials_used: line.actual.map(material => ({ item_id: material.item_id, quantity: material.quantity.trim() })) }),
      })),
    });
  };

  const contactForm = setup === 'contact' && <InventoryPartyForm inline={inline} shop={shop} kind={partyKind} onClose={() => setSetup(null)}
    onSaved={id => { setPartyId(id); setSetup(null); onCatalogChanged(); }} />;
  const itemForm = setup === 'item' && <section className="inventory-form" aria-label="New stock item">
    <h3>New stock item</h3>
    <InventoryItemForm shop={shop} catalog={catalog} inline stockOnly onClose={() => setSetup(null)}
      onSaved={id => {
        setLines(rows => {
          const empty = rows.find(row => !row.item);
          if (empty) return rows.map(row => row.key === empty.key ? { ...row, item: id } : row);
          return [...rows, { ...newLine(), item: id }];
        });
        setSetup(null);
        onCatalogChanged();
      }} />
  </section>;
  const fields = <>
    <form className="inventory-form" aria-label={documentLabels[kind]} onSubmit={submitForm} hidden={inline && Boolean(setup)}>
      {pending ? <p>Retry the {documentLabels[kind].toLowerCase()} dated {formatDisplayDate(pending.input.business_date)} with {pending.input.lines.length} item lines using the original posting reference.</p>
        : <fieldset disabled={busy} className="inventory-form">
        {correction && <label className="settings-field">Correction reason<input required maxLength={500} value={correctionReason} onChange={e=>setCorrectionReason(e.target.value)}/></label>}
        <label className="settings-field inventory-date">Date<input type="date" value={businessDate} min={correction?today:undefined} max={today} onChange={e => setBusinessDate(e.target.value)} required /></label>
        {kind === 'opening' && <p className="inventory-hint">Enter the quantity on hand and what each unit originally cost.</p>}
        {kind === 'count' && <p className="inventory-hint">Enter the quantity you counted. Increases use the current average cost. Enter a cost for items previously at zero stock.</p>}
        <div className="inventory-form">
          {lines.map((row, index) => {
            const selected = items.find(item => item.id === row.item);
            return <div className="inventory-entry-line" key={row.key}>
              <div className="inventory-line">
                <label className="settings-field">{kind === 'sale' ? 'Item or service' : 'Item'}
                  <Select searchable value={row.item} onChange={e => updateLine(row.key, { item: e.target.value, actual: undefined, quantity: '1', pack: false, price: kind==='sale' ? String((items.find(item=>item.id===e.target.value)?.selling_price_paisa||0)/100) : '' })}>
                    <option value="">{kind === 'sale' ? 'Choose item or service' : 'Choose item'}</option>
                    {items.filter(item => item.id === row.item || !lines.some(line => line.item === item.id)).map(item =>
                      <option key={item.id} value={item.id}>{item.name}{item.kind === 'service' ? ' · Service' : ''}</option>)}
                  </Select>
                </label>
                <label className="settings-field">{kind === 'count' ? 'Counted quantity' : 'Quantity'}{selected ? ` (${selected.unit})` : ''}
                  <input inputMode="decimal" value={row.quantity} onChange={e => updateLine(row.key, { quantity: e.target.value })} required />
                </label>
                {(kind !== 'use' && (kind !== 'count' || selected && Number(selected.quantity) === 0)) && <label className="settings-field">{priceTitle}
                  <input inputMode="decimal" value={row.price} onChange={e => updateLine(row.key, { price: e.target.value })} required />
                </label>}
              </div>
              {selected?.kind==='stock' && Number(selected.purchase_factor || 1)>1 && <label className="settings-field">Unit<select value={row.pack?'pack':'base'} onChange={e=>updateLine(row.key,{pack:e.target.value==='pack'})}><option value="base">{selected.unit}</option><option value="pack">{selected.purchase_unit} ({selected.purchase_factor} {selected.unit})</option></select></label>}
              {selected?.kind === 'service' && <ServiceMaterialFields catalog={catalog} serviceId={selected.id} quantity={parsed[index].quantity}
                actual={row.actual} onChange={actual => updateLine(row.key, { actual })} />}
              <div className="inventory-line-meta">
                {selected?.kind === 'stock' && <span>{displayInventoryQuantity(selected.quantity)} {selected.unit} on hand</span>}
                {kind !== 'count' && parsed[index].lineTotal !== null && <strong>{formatPaisa(parsed[index].lineTotal)}</strong>}
                {lines.length > 1 && <button type="button" className="inventory-text-button" onClick={() =>
                  setLines(current => current.filter(line => line.key !== row.key))}>Remove line</button>}
              </div>
            </div>;
          })}
          <div className="inventory-actions inventory-actions-start">
            <Button type="button" variant="secondary" disabled={lines.length >= Math.min(items.length, 50)}
              onClick={() => setLines(rows => [...rows, newLine()])}>Add line</Button>
            {(kind === 'purchase' || kind === 'sale') && <button type="button" className="inventory-text-button"
              disabled={lines.length >= 50 && lines.every(line => line.item)} onClick={() => setSetup('item')}>Add stock item</button>}
          </div>
        </div>
        {trade && <div className="inventory-form inventory-payment">
          <h3>Payment</h3>
            {trade && payment !== 'full' && <label className="settings-field">Due date<input type="date" min={businessDate} value={dueDate}
              onChange={e => setDueDate(e.target.value)} /></label>}
          <div className="inventory-fields">
            <label className="settings-field">Payment status
              <select value={payment} onChange={e => setPayment(e.target.value as typeof payment)}>
                <option value="full">Paid in full</option><option value="part">Part payment</option><option value="credit">Unpaid</option>
              </select>
            </label>
            {payment !== 'credit' && <label className="settings-field">Payment account
              <PaymentAccountSelect catalog={catalog} value={accountId} onChange={setAccountChoice} />
            </label>}
            {payment === 'part' && <label className="settings-field">Amount paid now
              <input inputMode="decimal" value={paid} onChange={e => setPaid(e.target.value)} required />
            </label>}
            <div>
              <label className="settings-field">{kind === 'sale' ? 'Customer' : 'Vendor'}{payment === 'full' ? ' (optional)' : ''}
                <Select searchable value={partyId} onChange={e => setPartyId(e.target.value)}>
                  <option value="">{parties.length ? 'Choose contact' : 'No contacts yet'}</option>
                  {parties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </Select>
              </label>
              <button type="button" className="inventory-text-button" onClick={() => setSetup('contact')}>Add {partyKind}</button>
            </div>
          </div>
        </div>}
        {(kind === 'count'||kind === 'use') ? <label className="settings-field">Reason for adjustment
          <textarea rows={2} value={note} maxLength={500} onChange={e => setNote(e.target.value)} required />
        </label> : <details className="inventory-optional">
          <summary>{trade ? 'Reference & note' : 'Add a note'}</summary>
          <div className="inventory-fields">
            {trade && <label className="settings-field">Reference<input value={reference} maxLength={120} onChange={e => setReference(e.target.value)} /></label>}

          </div>
          <label className="settings-field">Note<textarea rows={2} value={note} maxLength={500} onChange={e => setNote(e.target.value)} /></label>
        </details>}
        {kind !== 'count' && totalKnown && <div className="inventory-totals" aria-live="polite">
          <span>{kind === 'opening' ? 'Opening stock value' : 'Total'} <strong>{formatPaisa(total)}</strong></span>
          {trade && payment !== 'full' && paidAmount !== null && dueAmount >= 0 && <span>Outstanding <strong>{formatPaisa(dueAmount)}</strong></span>}
        </div>}
      </fieldset>}
      {(error || invalid) && <p role="alert" className="inventory-error">{error || invalid}</p>}
      <div className="inventory-actions">
        <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>Close</Button>
        <Button type="submit" isLoading={busy} disabled={!items.length && !pending}>{pending ? 'Retry posting' : `Post ${documentLabels[kind].toLowerCase()}`}</Button>
      </div>
    </form>
    {contactForm}
    {itemForm}
  </>;

  return inline ? fields : <Modal isOpen isBusy={busy} onClose={onClose} title={documentLabels[kind]} maxWidth="3xl">{fields}</Modal>;
}

export function PaymentAccountSelect({ catalog, value, onChange }: { catalog: InventoryCatalog; value: string; onChange: (id: string) => void }) {
  return <Select value={value} onChange={event => onChange(event.target.value)}>
    <option value="">Choose account</option>{catalog.accounts.map(account => <option key={account.id} value={account.id}>{account.name}</option>)}
  </Select>;
}

import { useState, type FormEvent } from 'react';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';
import { Select } from '../common/Select';
import { inventoryMoney, inventoryQuantity } from '../../lib/inventoryAmounts';
import { saveInventoryItem, saveInventoryParty, type InventoryCatalog, type InventoryItem, type InventoryParty } from '../../services/inventoryService';
import { useInventoryPosting } from './useInventoryPosting';

type FormActions = { shop: string; onClose: () => void; onSaved: (id: string) => void };

export function InventoryItemForm({ shop, catalog, item, onClose, onSaved, inline = false, stockOnly = false }: FormActions & {
  catalog: InventoryCatalog; item?: InventoryItem; inline?: boolean; stockOnly?: boolean;
}) {
  const [kind, setKind] = useState<InventoryItem['kind']>(item?.kind || 'stock');
  const [name, setName] = useState(item?.name || '');
  const [unit, setUnit] = useState(item?.unit || 'piece');
  const [sellingPrice,setSellingPrice]=useState(String((item?.selling_price_paisa||0)/100));
  const [minimum,setMinimum]=useState(item?.minimum_quantity||'0');
  const [purchaseUnit,setPurchaseUnit]=useState(item?.purchase_unit||'pack');
  const [factor,setFactor]=useState(item?.purchase_factor||'1');
  const [recipe, setRecipe] = useState(() => catalog.components.filter(c => c.service_id === item?.id)
    .map(c => ({ key: crypto.randomUUID(), item_id: c.item_id, quantity: String(c.quantity) })));
  const [invalid, setInvalid] = useState('');
  const { pending, busy, error, submit } = useInventoryPosting<Parameters<typeof saveInventoryItem>[2]>(
    `inventory:${shop}:item:${item?.id || 'new'}`, (key, input) => saveInventoryItem(shop, item?.id || key, input), onSaved,
  );
  const stock = catalog.items.filter(record => record.kind === 'stock');
  const submitForm = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) { void submit(); return; }
    const components = kind === 'service' ? recipe : [];
    setInvalid('');
    if (inventoryMoney(sellingPrice)===null || inventoryQuantity(minimum)===null || !inventoryQuantity(factor) || !purchaseUnit.trim() || !name.trim() || !unit.trim() || components.some(c => !c.item_id || !inventoryQuantity(c.quantity))
        || new Set(components.map(c => c.item_id)).size !== components.length) {
      setInvalid('Enter the name and unit. Choose each material once and enter its quantity per service.');
      return;
    }
    void submit({ name: name.trim(), unit: unit.trim(), kind, settings:{selling_price_paisa:inventoryMoney(sellingPrice)!,minimum_quantity:minimum,purchase_unit:purchaseUnit,purchase_factor:factor}, recipe: components.map(c => ({ item_id: c.item_id, quantity: c.quantity.trim() })) });
  };
  const updateMaterial = (key: string, change: Partial<(typeof recipe)[number]>) =>
    setRecipe(rows => rows.map(row => row.key === key ? { ...row, ...change } : row));
  const form = <form className="inventory-form" onSubmit={submitForm}>
      {pending ? <p>Retry saving {pending.input.name} using the original reference.</p> : <fieldset disabled={busy} className="inventory-form">
        <label className="settings-field">Item name<input autoComplete="off" value={name} onChange={e => setName(e.target.value)} maxLength={150} required /></label>
        <div className="inventory-fields">
          {!stockOnly && <label className="settings-field">Item type
            <Select value={kind} disabled={Boolean(item)} onChange={e => setKind(e.target.value as InventoryItem['kind'])}>
              <option value="stock">Stock item</option><option value="service">Service</option>
            </Select>
          </label>}
          <label className="settings-field">Unit<input list="shop-units" value={unit} onChange={e => setUnit(e.target.value)} placeholder={kind === 'stock' ? 'e.g. piece, sheet, metre' : 'e.g. job, printed page'} maxLength={40} required /></label>
        </div>
        <div className="inventory-fields"><label className="settings-field">Selling price<input inputMode="decimal" value={sellingPrice} onChange={e=>setSellingPrice(e.target.value)}/></label>
          {kind==='stock'&&<><label className="settings-field">Minimum stock<input inputMode="decimal" value={minimum} onChange={e=>setMinimum(e.target.value)}/></label>
          <label className="settings-field">Buy unit<input value={purchaseUnit} onChange={e=>setPurchaseUnit(e.target.value)}/></label><label className="settings-field">Units per pack<input inputMode="decimal" value={factor} onChange={e=>setFactor(e.target.value)}/></label></>}</div>
        <datalist id="shop-units">{["piece","sheet","gram","ml","metre","job"].map(value=><option key={value} value={value}/>)}</datalist>
        {kind === 'service' && <section className="inventory-form" aria-label="Materials per service">
          <div><h3>Materials per service</h3><p className="text-sm text-secondary">For one service unit. For example, one sheet per single-sided copy.</p></div>
          {recipe.map(row => <div className="inventory-line" key={row.key}>
            <label className="settings-field">Material
              <Select value={row.item_id} onChange={e => updateMaterial(row.key, { item_id: e.target.value })}>
                <option value="">Choose material</option>{stock.map(record => <option key={record.id} value={record.id}>{record.name} ({record.unit})</option>)}
              </Select>
            </label>
            <label className="settings-field">Quantity per service<input inputMode="decimal" value={row.quantity} onChange={e => updateMaterial(row.key, { quantity: e.target.value })} /></label>
            <Button type="button" variant="ghost" onClick={() => setRecipe(rows => rows.filter(c => c.key !== row.key))}>Remove</Button>
          </div>)}
          {stock.length ? <Button type="button" variant="secondary" disabled={recipe.length === 50}
            onClick={() => setRecipe(rows => [...rows, { key: crypto.randomUUID(), item_id: '', quantity: '' }])}>Add material</Button>
            : <p className="text-sm text-secondary">Create a stock item first to link it to a service.</p>}
        </section>}
      </fieldset>}
      {(invalid || error) && <p role="alert" className="inventory-error">{error || invalid}</p>}
      <div className="inventory-actions"><Button type="button" variant="ghost" disabled={busy} onClick={onClose}>Close</Button>
        <Button type="submit" isLoading={busy}>{pending ? 'Retry save' : 'Save item'}</Button></div>
    </form>;
  return inline ? form : <Modal isOpen isBusy={busy} onClose={onClose} title={item ? 'Edit item' : 'New item'}>{form}</Modal>;
}

export function InventoryPartyForm({ shop, kind, onClose, onSaved, inline = false }: FormActions & { kind: InventoryParty['kind']; inline?: boolean }) {
  const [name, setName] = useState('');
  const [phone,setPhone]=useState('');
  const { pending, busy, error, submit } = useInventoryPosting<{name:string;phone:string}>(
    `inventory:${shop}:party:${kind}`, (key, input) => saveInventoryParty(shop, key, kind, input.name, input.phone), onSaved,
  );
  const form = <form className="inventory-form" onSubmit={event => { event.preventDefault(); if (pending || name.trim()) void submit({name:name.trim(),phone:phone.trim()}); }}>
      {pending ? <p>Retry saving {pending.input.name} using the original reference.</p>
        : <><label className="settings-field">Name<input value={name} onChange={e => setName(e.target.value)} maxLength={150} required /></label><label className="settings-field">Phone<input type="tel" value={phone} maxLength={40} onChange={e=>setPhone(e.target.value)}/></label></>}
      {error && <p role="alert" className="inventory-error">{error}</p>}
      <div className="inventory-actions">
        <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>Close</Button>
        <Button type="submit" isLoading={busy}>{pending ? 'Retry save' : `Save ${kind}`}</Button>
      </div>
    </form>;
  return inline ? <section className="inventory-form" aria-label={`Add ${kind}`}>
    <h3>Add {kind}</h3>
    {form}
  </section> : <Modal isOpen isBusy={busy} onClose={onClose} title={`Add ${kind}`}>{form}</Modal>;
}

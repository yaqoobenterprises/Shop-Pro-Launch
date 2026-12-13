import { useEffect, useState } from 'react';
import { inventoryService } from '../../services/inventoryService';
import { inventoryMinor, inventoryPrice } from '../../lib/inventoryNumbers';
import { Input } from '../common/Input';
import { Button } from '../ui/button';
import { PartySelect } from './PartySelect';
import type { InventoryItem, InventoryPage } from '../../types/inventory';
import type { DocumentLine } from '../../types/parties';
export function DocumentLineEditor({ org, customer, lines, onChange, locked }: {
  org: string; customer: boolean; lines: DocumentLine[]; onChange: (lines: DocumentLine[]) => void; locked: boolean;
}) {
  const [page, setPage] = useState<InventoryPage | null>(null), [search, setSearch] = useState(''), [error, setError] = useState('');
  const [busy, setBusy] = useState(false), [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true; setBusy(true); setError('');
    const timer = setTimeout(() => { inventoryService.list(org, { search, state: 'active' }).then(value => { if (active) setPage(value); })
      .catch(failure => { if (active) setError(failure.message); }).finally(() => { if (active) setBusy(false); }); }, 180);
    return () => { active = false; clearTimeout(timer); };
  }, [org, search, version]);
  function add(item?: InventoryItem) {
    onChange([...lines, { clientId: crypto.randomUUID(), itemId: item?.id || null, description: item?.name || '', quantity: '1', unitPriceMinor: item ? (customer ? item.priceMinor : item.costMinor || '0') : '0' }]);
  }
  function update(index: number, patch: Partial<DocumentLine>) { onChange(lines.map((line, position) => position === index ? { ...line, ...patch } : line)); }
  return <div className="party-form">
    <Input label="Find inventory item" placeholder="Search item name or SKU" value={search} maxLength={100} disabled={locked} onChange={event => setSearch(event.target.value)} />
    {busy && <p role="status" className="party-hint">Loading stock items…</p>}
    {error && <p role="alert">{error} <Button type="button" variant="outline" onClick={() => setVersion(value => value + 1)}>Retry items</Button></p>}
    <PartySelect label="Add stock item" value="" disabled={locked || busy || lines.length >= 50} onChange={id => { const item = page?.rows.find(row => row.id === id); if (item) add(item); }}>
      <option value="">Choose an inventory item</option>{page?.rows.map(item => <option key={item.id} value={item.id}>{item.name} · {item.quantity} {item.unit} available</option>)}
    </PartySelect>
    {page?.hasMore && <p className="party-hint">Search by item name or SKU to narrow the results.</p>}
    <Button type="button" variant="outline" disabled={locked || lines.length >= 50} onClick={() => add()}>Add service / other line</Button>
    {lines.map((line, index) => <fieldset className="party-form rounded-lg border border-border p-3" disabled={locked} key={line.clientId || index}>
      <legend className="px-1 text-sm font-semibold">Line {index + 1}{line.itemId ? ` · ${line.description}` : ' · Service / other'}</legend>
      {!line.itemId && <Input label={`Description ${index + 1}`} required maxLength={100} value={line.description} onChange={event => update(index, { description: event.target.value })} />}
      <Input label={`Quantity ${index + 1}`} required inputMode="decimal" value={line.quantity} onChange={event => update(index, { quantity: event.target.value })} />
      <LinePrice value={line.unitPriceMinor} label={`Unit price ${index + 1} (Rs)`} onChange={value => update(index, { unitPriceMinor: value })} />
      <Button type="button" variant="ghost" onClick={() => onChange(lines.filter((_, position) => position !== index))}>Remove line {index + 1}</Button>
    </fieldset>)}
    <p className="party-hint">{customer ? 'Stock items are deducted when this sale is saved.' : 'Stock items are added when this purchase is saved.'} Services do not change stock.</p>
  </div>;
}
function LinePrice({ value, label, onChange }: { value: string; label: string; onChange: (value: string) => void }) {
  const [text, setText] = useState(inventoryPrice(value));
  return <Input label={label} inputMode="decimal" required value={text} onChange={event => {
    setText(event.target.value); try { onChange(inventoryMinor(event.target.value)); } catch { onChange('invalid'); }
  }} />;
}

import { displayInventoryQuantity, inventoryQuantity } from '../../lib/inventoryAmounts';
import type { InventoryCatalog, InventoryMaterialUsage } from '../../services/inventoryService';
import { Button } from '../common/Button';
import { Select } from '../common/Select';

export type MaterialRow = InventoryMaterialUsage & { key: string };
const materialRow = (item_id = '', quantity = ''): MaterialRow => ({ key: crypto.randomUUID(), item_id, quantity });

function materialTotal(perUnit: string, units: bigint): string {
  const consumed = (inventoryQuantity(perUnit) ?? 0n) * units;
  const digits = consumed.toString().padStart(9, '0');
  return displayInventoryQuantity(`${digits.slice(0, -8)}.${digits.slice(-8)}`);
}

export function ServiceMaterialFields({ catalog, serviceId, quantity, actual, onChange }: {
  catalog: InventoryCatalog; serviceId: string; quantity: bigint | null; actual?: MaterialRow[];
  onChange: (rows: MaterialRow[] | undefined) => void;
}) {
  const stock = catalog.items.filter(item => item.kind === 'stock');
  const preset = catalog.components.filter(component => component.service_id === serviceId);
  if (!stock.length) return null;

  return <details className="inventory-materials"><summary>Materials</summary>
    <div className="inventory-materials-head">
      <h3>Materials used</h3>
      <button type="button" className="inventory-text-button" onClick={() => onChange(actual ? undefined
        : preset.length ? preset.map(component => materialRow(component.item_id, quantity ? materialTotal(component.quantity, quantity) : ''))
          : [materialRow()])}>
        {actual ? 'Use service preset' : 'Enter actual usage'}
      </button>
    </div>
    {actual ? <div className="inventory-form">
      <p className="inventory-hint">Total materials used for this line.</p>
      {actual.map(row => <div className="inventory-fields inventory-material-row" key={row.key}>
        <label className="settings-field">Material
          <Select searchable value={row.item_id} onChange={event => onChange(actual.map(material =>
            material.key === row.key ? { ...material, item_id: event.target.value } : material))}>
            <option value="">Choose material</option>
            {stock.filter(item => item.id === row.item_id || !actual.some(material => material.item_id === item.id))
              .map(item => <option key={item.id} value={item.id}>{item.name} ({item.unit})</option>)}
          </Select>
        </label>
        <label className="settings-field">Quantity used
          <input inputMode="decimal" value={row.quantity} required onChange={event => onChange(actual.map(material =>
            material.key === row.key ? { ...material, quantity: event.target.value } : material))} />
        </label>
        {actual.length > 1 && <Button type="button" variant="ghost" onClick={() => onChange(actual.filter(material => material.key !== row.key))}>Remove material</Button>}
      </div>)}
      {actual.length < Math.min(stock.length, 50) &&
        <Button type="button" variant="ghost" className="justify-self-start" onClick={() => onChange([...actual, materialRow()])}>Add material</Button>}
    </div> : preset.length ? <ul className="inventory-material-preset">
      {preset.map(component => {
        const item = stock.find(material => material.id === component.item_id);
        return item && <li key={component.item_id}><span>{item.name}</span><strong>
          {quantity ? materialTotal(component.quantity, quantity) : displayInventoryQuantity(component.quantity)} {item.unit}{quantity ? '' : ' per unit'}
        </strong></li>;
      })}
    </ul> : <p className="inventory-hint">No materials set for this service.</p>}
  </details>;
}

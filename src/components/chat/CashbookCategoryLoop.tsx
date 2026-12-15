import { useState } from 'react';

interface Item { id: string; name: string }
interface Props {
  items: readonly Item[]; selected: string; label: string; disabled?: boolean; onSelect: (id: string) => void;
}

/** Static shortcuts keep frequent choices visible without moving while entering money. */
export function CashbookCategoryLoop({ items, selected, label, disabled = false, onSelect }: Props) {
  const [expanded, setExpanded] = useState(false);
  const selectedItem = items.find(item => item.id === selected);
  const visible = expanded ? [...items] : items.slice(0, 3);
  if (!expanded && selectedItem && !visible.some(item => item.id === selected)) visible.push(selectedItem);
  return <div className="cashbook-category-shortcuts" role="group" aria-label={label}>
    {visible.map(item => <button type="button" key={item.id} aria-pressed={selected === item.id}
      disabled={disabled} onClick={() => onSelect(item.id)}>{item.name}</button>)}
    {items.length > 3 && <button type="button" className="cashbook-more-categories" aria-expanded={expanded}
      disabled={disabled} onClick={() => setExpanded(value => !value)}>{expanded ? 'Fewer categories' : 'More categories'}</button>}
  </div>;
}

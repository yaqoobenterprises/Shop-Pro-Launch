import { useRef, useState } from "react";
import { useBook, useSaveItem } from "../../data/hooks";
import type { Item } from "../../engine/types";
import { inventoryReport } from "../../engine/books-reports";
import { Drawer } from "../../ui/Drawer";
import { Field } from "../../ui/Field";
import { Input } from "../../ui/Input";
import { AmountInput } from "../../ui/AmountInput";
import { Button } from "../../ui/Button";
import { formatMoney } from "../../lib/money";
import { toast } from "../../ui/Toast";
import { pricePaisa } from "../daily/draft";
export function ItemDrawer({ item, onClose, onSaved }: { item?: Item; onClose: () => void; onSaved?: (id: string) => void }) {
  const save = useSaveItem(), book = useBook(b => b)!;
  const income = item?.income_account_id ?? [...book.accounts.values()].find(a => a.type === "income" && a.code === 4010)?.id;
  const [name, setName] = useState(item?.name ?? ""), [unit, setUnit] = useState(item?.unit ?? "pcs"), [price, setPrice] = useState(item ? formatMoney(item.sale_price) : ""), [note, setNote] = useState(item?.note ?? ""), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const id = useRef(item?.id ?? crypto.randomUUID()), guard = useRef(false);
  async function submit(archive?: boolean) {
    if (guard.current) return; guard.current = true; setBusy(true); setError("");
    try {
      if (!name.trim()) { setError("Enter an item name"); return; } if (!unit.trim()) { setError("Enter a unit"); return; }
      if (archive && inventoryReport(book, book.today).rows.find(r => r.item_id === id.current)?.qtyMilli) { setError("Clear this item's stock before archiving"); return; }
      await save({ id: id.current, name: name.trim(), unit: unit.trim(), sale_price: pricePaisa(price || "0"), note, income_account_id: income, ...(archive === undefined ? {} : { archived: archive }) });
      toast(item ? "Item saved" : "Item added"); onSaved?.(id.current); onClose();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save. Try again."); } finally { guard.current = false; setBusy(false); }
  }
  return <Drawer title={item ? "Edit item" : "New item"} open onOpenChange={v => { if (!v && !busy) onClose(); }} footer={<>{item && <Button variant="ghost" disabled={busy} onClick={() => void submit(!item.archived_at)}>{item.archived_at ? "Restore" : "Archive"}</Button>}<Button onClick={onClose} disabled={busy}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => void submit()}>Save item</Button></>}>
    <form className="stack" onSubmit={e => { e.preventDefault(); void submit(); }}>{error && <p role="alert" className="error">{error}</p>}
      <Field label="Name"><Input autoFocus value={name} onChange={e => setName(e.target.value)} maxLength={60} /></Field><Field label="Unit"><Input value={unit} onChange={e => setUnit(e.target.value)} maxLength={12} /></Field>
      <Field label="Sale price"><AmountInput optional textValue={price} onTextChange={setPrice} onValueChange={() => {}} /></Field><Field label="Note"><Input value={note} onChange={e => setNote(e.target.value)} maxLength={200} /></Field><button type="submit" hidden />
    </form>
  </Drawer>;
}

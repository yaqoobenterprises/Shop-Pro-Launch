import { useRef, useState } from "react";
import { useBook, useSaveItem } from "../../data/hooks";
import { Drawer } from "../../ui/Drawer";
import { Field } from "../../ui/Field";
import { Input } from "../../ui/Input";
import { AmountInput } from "../../ui/AmountInput";
import { Button } from "../../ui/Button";
import { pricePaisa } from "./draft";
export function ItemDrawer({ onClose, onSaved }: { onClose: () => void; onSaved: (id: string) => void }) {
  const save = useSaveItem(), income = useBook(b => [...(b?.accounts.values() ?? [])].find(a => a.type === "income" && !a.archived_at)?.id);
  const [name, setName] = useState(""), [unit, setUnit] = useState("pcs"), [price, setPrice] = useState(""), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const id = useRef(crypto.randomUUID()), guard = useRef(false);
  async function submit() {
    if (guard.current) return;
    guard.current = true; setBusy(true); setError("");
    try {
      if (!name.trim()) { setError("Enter an item name"); return; }
      if (!unit.trim()) { setError("Enter a unit"); return; }
      await save({ id: id.current, name: name.trim(), unit: unit.trim(), sale_price: pricePaisa(price || "0"), income_account_id: income });
      onSaved(id.current); onClose();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save. Try again."); }
    finally { guard.current = false; setBusy(false); }
  }
  return <Drawer title="New item" open onOpenChange={v => { if (!v && !busy) onClose(); }} footer={<><Button onClick={onClose} disabled={busy}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => void submit()}>Save item</Button></>}>
    <form className="stack" onSubmit={e => { e.preventDefault(); void submit(); }}>
      {error && <p role="alert" className="error">{error}</p>}
      <Field label="Name"><Input autoFocus value={name} onChange={e => setName(e.target.value)} maxLength={80} /></Field>
      <Field label="Unit"><Input value={unit} onChange={e => setUnit(e.target.value)} maxLength={20} /></Field>
      <Field label="Sale price"><AmountInput optional textValue={price} onTextChange={setPrice} onValueChange={() => {}} /></Field>
      <button type="submit" hidden aria-hidden="true" />
    </form>
  </Drawer>;
}

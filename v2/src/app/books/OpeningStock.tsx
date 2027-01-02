import { useRef, useState } from "react";
import { useBook, useWorkspace } from "../../data/hooks";
import type { Book } from "../../engine/book";
import { EngineError, type Draft } from "../../engine/types";
import { openingStockValue } from "../../engine/books-reports";
import { parseQty } from "../../lib/qty";
import { Drawer } from "../../ui/Drawer";
import { Field } from "../../ui/Field";
import { Input } from "../../ui/Input";
import { DateInput } from "../../ui/DateInput";
import { Button } from "../../ui/Button";
import { AmountInput } from "../../ui/AmountInput";
import { toast } from "../../ui/Toast";
import { pricePaisa } from "../daily/draft";
import { money, useFollowToday } from "./common";

/** True while an item has no entries at all, so opening stock is still the right way to add what was already there. */
export function canAddOpeningStock(book: Book, itemId: string): boolean {
  for (const e of book.entries.values()) if (!e.deleted_at && e.item_ids.includes(itemId)) return false;
  return true;
}
/** Quantity and cost text → the opening entry for one item, or null when no quantity was entered. */
export function openingStockDraft(
  id: string,
  itemId: string,
  qty: string,
  cost: string,
  date: string,
): Draft | null {
  if (!qty.trim()) return null;
  let qtyMilli: number;
  try {
    qtyMilli = parseQty(qty);
  } catch {
    throw new EngineError("qty", "Enter a quantity with at most 3 decimals");
  }
  if (qtyMilli <= 0) throw new EngineError("qty", "Opening stock must be more than 0");
  return {
    id,
    kind: "opening",
    date,
    memo: "Opening stock",
    input: { item_id: itemId, qtyMilli, unit_cost: pricePaisa(cost || "0") },
  };
}
export function openingValueText(qty: string, cost: string): string {
  let qtyMilli = 0;
  try {
    qtyMilli = qty.trim() ? parseQty(qty) : 0;
  } catch {
    /* shown as Rs 0 until it parses */
  }
  let unit = 0;
  try {
    unit = pricePaisa(cost || "0");
  } catch {
    /* same */
  }
  return money(openingStockValue(qtyMilli, unit));
}
/** Quantity and cost fields with the value under them. Shared by the add-item drawer and the item page. */
export function OpeningStockFields({
  qty,
  cost,
  onQty,
  onCost,
  error,
  unit,
}: {
  qty: string;
  cost: string;
  onQty: (v: string) => void;
  onCost: (v: string) => void;
  error?: Record<string, string>;
  unit?: string;
}) {
  return (
    <>
      <div className="field-row">
        <Field label={`Quantity${unit ? ` (${unit})` : ""}`} error={error?.qty}>
          <Input value={qty} inputMode="decimal" placeholder="0" onChange={e => onQty(e.target.value)} />
        </Field>
        <Field label="Cost per unit" error={error?.amount}>
          <AmountInput optional textValue={cost} onTextChange={onCost} onValueChange={() => {}} />
        </Field>
      </div>
      <p className="book-result" aria-live="polite">
        Value <strong>{openingValueText(qty, cost)}</strong>
      </p>
    </>
  );
}
export function OpeningStockDrawer({ itemId, onClose }: { itemId: string; onClose: () => void }) {
  const book = useBook(b => b)!,
    { book: writes } = useWorkspace(),
    item = book.items.get(itemId);
  const [qty, setQty] = useState(""),
    [cost, setCost] = useState(""),
    [date, setDate] = useState(book.today);
  const [error, setError] = useState<Record<string, string>>({}),
    [busy, setBusy] = useState(false);
  useFollowToday(book.today, date, setDate);
  const id = useRef(crypto.randomUUID()),
    guard = useRef(false);
  async function post() {
    if (guard.current || !writes) return;
    guard.current = true;
    setBusy(true);
    setError({});
    try {
      const d = openingStockDraft(id.current, itemId, qty, cost, date);
      if (!d) throw new EngineError("qty", "Enter a quantity");
      await writes.post(d);
      toast(`Opening stock · ${money(writes.getSnapshot()!.entries.get(d.id)!.amount)}`);
      onClose();
    } catch (e) {
      setError({
        [e instanceof EngineError ? (e.code === "qty" ? "qty" : (e.field ?? "form")) : "form"]:
          e instanceof Error ? e.message : "Could not save. Try again.",
      });
    } finally {
      guard.current = false;
      setBusy(false);
    }
  }
  return (
    <Drawer
      title="Add opening stock"
      description="Stock you already had before using Shop Pro. It adds to your capital, not to profit."
      open
      onOpenChange={v => {
        if (!v && !busy) onClose();
      }}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void post()}>
            Add opening stock
          </Button>
        </>
      }
    >
      <form
        className="stack"
        onSubmit={e => {
          e.preventDefault();
          void post();
        }}
      >
        <h3>{item?.name}</h3>
        {error.form && (
          <p role="alert" className="error">
            {error.form}
          </p>
        )}
        <OpeningStockFields
          qty={qty}
          cost={cost}
          onQty={setQty}
          onCost={setCost}
          error={error}
          unit={item?.unit}
        />
        <Field label="Date" error={error.date}>
          <DateInput value={date} onValueChange={setDate} />
        </Field>
        <button type="submit" hidden />
      </form>
    </Drawer>
  );
}

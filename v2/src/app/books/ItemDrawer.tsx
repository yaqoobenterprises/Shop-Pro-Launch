import { useRef, useState } from "react";
import { useBook, useWorkspace } from "../../data/hooks";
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
import { EngineError } from "../../engine/types";
import { OpeningStockFields, openingStockDraft } from "./OpeningStock";
import { ReviewChange } from "../daily/ReviewChange";
export function ItemDrawer({
  item,
  onClose,
  onSaved,
}: {
  item?: Item;
  onClose: () => void;
  onSaved?: (id: string) => void;
}) {
  const book = useBook(b => b)!,
    { book: writes, store } = useWorkspace();
  // The item as this form got it: a newer change from another device is compared with it when saving.
  const [opened] = useState(item),
    [review, setReview] = useState<string | null>(null);
  const income =
    opened?.income_account_id ??
    [...book.accounts.values()].find(a => a.type === "income" && a.code === 4010)?.id;
  const [name, setName] = useState(item?.name ?? ""),
    [unit, setUnit] = useState(item?.unit ?? "pcs"),
    [price, setPrice] = useState(item ? formatMoney(item.sale_price) : ""),
    [note, setNote] = useState(item?.note ?? ""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const id = useRef(item?.id ?? crypto.randomUUID()),
    openingId = useRef(crypto.randomUUID()),
    guard = useRef(false);
  const [qty, setQty] = useState(""),
    [cost, setCost] = useState(""),
    [fieldError, setFieldError] = useState<Record<string, string>>({});
  async function submit(archive?: boolean) {
    if (guard.current) return;
    guard.current = true;
    setBusy(true);
    setError("");
    setFieldError({});
    try {
      if (!name.trim()) {
        setError("Enter an item name");
        return;
      }
      if (!unit.trim()) {
        setError("Enter a unit");
        return;
      }
      if (archive && inventoryReport(book, book.today).rows.find(r => r.item_id === id.current)?.qtyMilli) {
        setError("Clear this item's stock before archiving");
        return;
      }
      const fields = {
        id: id.current,
        name: name.trim(),
        unit: unit.trim(),
        sale_price: pricePaisa(price || "0"),
        note: note.trim(),
        income_account_id: income,
      };
      if (!writes) throw new Error("Could not save. Try again.");
      if (opened) {
        const { id: itemId, ...form } = fields,
          held = await writes.saveDetails("save_item", itemId, opened, form, archive);
        if (held) {
          setReview(held);
          return;
        }
      } else {
        // The item and its opening stock are queued together, so they also work offline and sync in order.
        await writes.addItem(
          fields,
          openingStockDraft(openingId.current, id.current, qty, cost, book.today) ?? undefined,
        );
      }
      toast(item ? "Item saved" : qty.trim() ? `${fields.name} added with opening stock` : "Item added");
      onSaved?.(id.current);
      onClose();
    } catch (e) {
      if (e instanceof EngineError && (e.code === "qty" || e.field === "amount"))
        setFieldError({ [e.code === "qty" ? "qty" : "amount"]: e.message });
      else setError(e instanceof Error ? e.message : "Could not save. Try again.");
    } finally {
      guard.current = false;
      setBusy(false);
    }
  }
  const refused = review ? store?.getSnapshot().outbox.find(i => i.op_id === review) : undefined;
  if (refused) return <ReviewChange rejected={refused} onClose={onClose} />;
  return (
    <Drawer
      title={item ? "Edit item" : "New item"}
      open
      onOpenChange={v => {
        if (!v && !busy) onClose();
      }}
      footer={
        <>
          {item && (
            <Button variant="ghost" disabled={busy} onClick={() => void submit(!item.archived_at)}>
              {item.archived_at ? "Restore" : "Archive"}
            </Button>
          )}
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void submit()}>
            Save item
          </Button>
        </>
      }
    >
      <form
        className="stack"
        onSubmit={e => {
          e.preventDefault();
          void submit();
        }}
      >
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <Field label="Name">
          <Input autoFocus value={name} onChange={e => setName(e.target.value)} maxLength={60} />
        </Field>
        <Field label="Unit">
          <Input value={unit} onChange={e => setUnit(e.target.value)} maxLength={12} />
        </Field>
        <Field label="Sale price">
          <AmountInput optional textValue={price} onTextChange={setPrice} onValueChange={() => {}} />
        </Field>
        <Field label="Note">
          <Input value={note} onChange={e => setNote(e.target.value)} maxLength={200} />
        </Field>
        {!item && (
          <section className="form-section" aria-labelledby="opening-stock-title">
            <h3 id="opening-stock-title">
              Opening stock <span className="meta">Optional</span>
            </h3>
            <p className="meta">
              How many you have now, before using Shop Pro. It adds to your capital, not to profit.
            </p>
            <OpeningStockFields
              qty={qty}
              cost={cost}
              onQty={setQty}
              onCost={setCost}
              error={fieldError}
              unit={unit.trim() || undefined}
            />
          </section>
        )}
        <button type="submit" hidden />
      </form>
    </Drawer>
  );
}

import { useMemo, useRef, useState } from "react";
import { useBook, useWorkspace } from "../../data/hooks";
import { EngineError, type Entry } from "../../engine/types";
import { adjustmentPreview } from "../../engine/books-reports";
import { itemDefaultCost } from "../../engine/daily-reports";
import { object } from "../../engine/validation";
import { formatQty, parseQty } from "../../lib/qty";
import { formatMoney } from "../../lib/money";
import { Drawer } from "../../ui/Drawer";
import { Field } from "../../ui/Field";
import { Input } from "../../ui/Input";
import { DateInput } from "../../ui/DateInput";
import { Button } from "../../ui/Button";
import { AmountInput } from "../../ui/AmountInput";
import { Dialog } from "../../ui/Dialog";
import { toast } from "../../ui/Toast";
import { pricePaisa } from "../daily/draft";
import { money, useFollowToday } from "./common";
import { contentOf } from "../../data/book-store";
import type { EditBase } from "../../data/types";
export function StockDrawer({
  itemId,
  entry,
  onClose,
  onOpening,
}: {
  itemId: string;
  entry?: Entry;
  onClose: () => void;
  onOpening?: () => void;
}) {
  const book = useBook(b => b)!,
    { book: writes } = useWorkspace(),
    i = object(entry?.input);
  const [qty, setQty] = useState(entry ? formatQty(Number(i.qtyMilli)) : ""),
    [cost, setCost] = useState(formatMoney(Number(i.unit_cost ?? itemDefaultCost(book, itemId, book.today))));
  const [date, setDate] = useState(entry?.date ?? book.today),
    [memo, setMemo] = useState(entry?.memo ?? ""),
    [error, setError] = useState<Record<string, string>>({}),
    [busy, setBusy] = useState(false),
    [deleting, setDeleting] = useState(false);
  useFollowToday(book.today, date, setDate, !entry);
  const id = useRef(entry?.id ?? crypto.randomUUID()),
    created = useRef(new Date().toISOString()),
    guard = useRef(false);
  function draft() {
    let qtyMilli: number;
    try {
      qtyMilli = parseQty(qty);
    } catch {
      throw new EngineError("qty", "Enter a quantity with at most 3 decimals");
    }
    return {
      id: id.current,
      kind: "stock_adjust" as const,
      created_at: created.current,
      date,
      memo,
      input: { item_id: itemId, qtyMilli, ...(qtyMilli > 0 ? { unit_cost: pricePaisa(cost || "0") } : {}) },
    };
  }
  const [opened] = useState(() => {
    if (!entry) return null;
    const base = contentOf(entry);
    try {
      return { entry: base, form: contentOf(draft() as EditBase) };
    } catch {
      return { entry: base, form: base };
    }
  });
  const preview = useMemo(() => {
    try {
      return adjustmentPreview(book, draft(), !!entry);
    } catch {
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- draft() reads these and the item, which stays the same while this is open
  }, [book, qty, cost, date, memo, entry]);
  async function post(remove = false) {
    if (guard.current || !writes) return;
    guard.current = true;
    setBusy(true);
    setError({});
    try {
      if (remove && entry) {
        await writes.remove(entry.id, opened?.entry);
        toast("Entry deleted", {
          label: "Undo",
          onClick: () => {
            void writes
              .restore(entry.id)
              .then(() => toast("Undone"))
              .catch(e => toast(e.message));
          },
        });
      } else {
        const d = draft();
        adjustmentPreview(book, d, !!entry);
        if (entry) {
          const { created_at: _, ...edit } = d,
            outcome = await writes.saveEdit(d.id, edit, opened!.entry, opened!.form);
          if (outcome === "conflict") return; // Its review opens by itself, with both versions.
          toast(outcome === "merged" ? "Saved. Newer changes from another device were kept" : "Saved");
        } else {
          await writes.post(d);
          toast(`Stock adjustment · ${money(writes.getSnapshot()!.entries.get(d.id)!.amount)}`, {
            label: "Undo",
            onClick: () => {
              void writes
                .remove(d.id)
                .then(() => toast("Undone"))
                .catch(e => toast(e.message));
            },
          });
        }
      }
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
      title="Adjust stock"
      open
      onOpenChange={v => {
        if (!v && !busy) onClose();
      }}
      footer={
        <>
          {entry && (
            <Button variant="danger" onClick={() => setDeleting(true)} disabled={busy}>
              Delete
            </Button>
          )}
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void post()}>
            {entry ? "Save" : "Post"}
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
        <h3>{book.items.get(itemId)?.name}</h3>
        {!entry && (
          <p className="meta">
            For stock you already had before using Shop Pro, use{" "}
            {onOpening ? (
              <button type="button" className="link-button" onClick={onOpening}>
                Opening stock
              </button>
            ) : (
              "Opening stock"
            )}
            .
          </p>
        )}
        {error.form && (
          <p role="alert" className="error">
            {error.form}
          </p>
        )}
        <Field label="Quantity change" error={error.qty ?? error.items}>
          <Input autoFocus value={qty} onChange={e => setQty(e.target.value)} inputMode="decimal" />
        </Field>
        <span className="meta">Use + to add or − to remove stock.</span>
        {!qty.trim().startsWith("-") && (
          <Field label="Cost per unit" error={error.amount}>
            <AmountInput optional textValue={cost} onTextChange={setCost} onValueChange={() => {}} />
          </Field>
        )}
        <Field label="Date" error={error.date}>
          <DateInput value={date} onValueChange={setDate} />
        </Field>
        <Field label="Reason" error={error.memo}>
          <Input value={memo} maxLength={200} onChange={e => setMemo(e.target.value)} />
        </Field>
        <p className="book-result" aria-live="polite">
          Resulting stock{" "}
          <strong>{preview ? `${formatQty(preview.qtyMilli)} ${preview.item.unit}` : "—"}</strong>
          <br />
          Value <strong>{preview ? money(preview.value) : "—"}</strong>
        </p>
        <button type="submit" hidden />
      </form>
      {deleting && (
        <Dialog
          title={`Delete entry ${entry?.no ? `#${entry.no}` : "waiting to sync"}?`}
          open
          onOpenChange={setDeleting}
          footer={
            <>
              <Button onClick={() => setDeleting(false)}>Cancel</Button>
              <Button variant="danger" loading={busy} onClick={() => void post(true)}>
                Delete
              </Button>
            </>
          }
        >
          {null}
        </Dialog>
      )}
    </Drawer>
  );
}

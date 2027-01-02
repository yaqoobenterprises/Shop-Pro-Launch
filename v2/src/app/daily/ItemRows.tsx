import { useMemo } from "react";
import { Plus, X } from "lucide-react";
import type { Book } from "../../engine/book";
import { itemDefaultCost, itemRowTotals } from "../../engine/daily-reports";
import { stockOnHand } from "../../engine/reports";
import type { Entry } from "../../engine/types";
import { formatMoney } from "../../lib/money";
import { parseQty } from "../../lib/qty";
import { Button } from "../../ui/Button";
import { Picker } from "../../ui/Picker";
import { buying, newRow, pricePaisa, withTotal, type FormDraft, type ItemRow } from "./draft";
import { money } from "./shared";

/** What a buying row comes to while its own total has not been typed. */
const rowTotal = (r: ItemRow) => {
  try {
    return formatMoney(itemRowTotals([{ qtyMilli: parseQty(r.qty), price: pricePaisa(r.price) }]).total);
  } catch {
    return "";
  }
};

/** The items of a sale, a purchase or a return: one row each, and their total. */
export function ItemRows({
  q,
  book,
  sale,
  totals,
  error,
  patch,
  onSelect,
  onNew,
}: {
  q: FormDraft;
  book: Book;
  /** The sale being returned, when it is known. */
  sale?: Entry;
  totals: ReturnType<typeof itemRowTotals> | null;
  error?: string;
  patch: (values: Partial<FormDraft>) => void;
  onSelect: (key: string, item: string) => void;
  onNew: (key: string) => void;
}) {
  const selling = q.kind === "sale" || q.kind === "sale_return";
  const stock = useMemo(() => stockOnHand(book, q.date), [book, q.date]);
  const setRow = (key: string, change: Partial<ItemRow>) =>
    patch({ rows: q.rows.map(r => (r.key === key ? withTotal({ ...r, ...change }) : r)) });
  return (
    <div className={`items full${error ? " err" : ""}`}>
      <div className="f-head">
        <span className="f-lbl">Items</span>
        {error ? (
          <span className="f-err" role="alert">
            {error}
          </span>
        ) : sale ? (
          <span className="f-side">Return of sale {sale.no ? `#${sale.no}` : "waiting to sync"}</span>
        ) : selling ? (
          <button type="button" className="linkish" onClick={() => patch({ mode: "amount" })}>
            Amount only
          </button>
        ) : (
          <span className="f-side">Type the cost of one, or the row total</span>
        )}
      </div>
      <div className="it-grid it-head" aria-hidden="true">
        <span>Item</span>
        <span>Quantity</span>
        <span>{buying(q.kind) ? "Unit cost" : "Price"}</span>
        <span>{buying(q.kind) ? "Row total" : "Total"}</span>
        <span />
      </div>
      <div className="it-rows">
        {q.rows.map((r, index) => (
          <div className="it-grid it-row" key={r.key}>
            <Picker
              label={`Item ${index + 1}`}
              placeholder="Choose item"
              value={r.item}
              onValueChange={v => onSelect(r.key, v)}
              addLabel="New item"
              onAdd={() => onNew(r.key)}
              options={[...book.items.values()]
                .filter(i => !i.archived_at || i.id === r.item)
                .map(i => ({
                  value: i.id,
                  label: i.name,
                  meta: `${money(buying(q.kind) ? itemDefaultCost(book, i.id, q.date) : i.sale_price)} · ${stock.find(s => s.item_id === i.id)?.qty ?? "0"} ${i.unit}`,
                }))}
            />
            <span className="it-lbl" aria-hidden="true">
              Quantity
            </span>
            <span className="it-lbl" aria-hidden="true">
              {buying(q.kind) ? "Unit cost" : "Price"}
            </span>
            <input
              className="ctl number"
              aria-label={`Quantity ${index + 1}`}
              inputMode="decimal"
              autoComplete="off"
              placeholder="1"
              value={r.qty}
              onChange={e => setRow(r.key, { qty: e.target.value })}
            />
            <input
              className="ctl number"
              aria-label={`${buying(q.kind) ? "Cost" : "Price"} ${index + 1}`}
              inputMode="decimal"
              autoComplete="off"
              placeholder="0"
              value={r.price}
              onChange={e => setRow(r.key, { price: e.target.value, total: undefined })}
            />
            {buying(q.kind) ? (
              <>
                <span className="it-sum-label" aria-hidden="true">
                  Row total
                </span>
                <input
                  className="ctl number it-sum"
                  aria-label={`Total ${index + 1}`}
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="Total"
                  value={r.total ?? rowTotal(r)}
                  onChange={e => setRow(r.key, { total: e.target.value })}
                />
              </>
            ) : (
              <span className={`it-total number${totals?.amounts[index] === undefined ? " empty" : ""}`}>
                {totals?.amounts[index] === undefined ? "—" : formatMoney(totals.amounts[index]!)}
              </span>
            )}
            <button
              type="button"
              className="it-x"
              aria-label={`Remove item ${index + 1}`}
              hidden={q.rows.length === 1}
              onClick={() => patch({ rows: q.rows.filter(row => row.key !== r.key) })}
            >
              <X aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
      <div className="it-foot">
        <Button variant="ghost" size="sm" onClick={() => patch({ rows: [...q.rows, newRow()] })}>
          <Plus aria-hidden="true" />
          Add item
        </Button>
        <span className="sum">
          Total <strong className="number">{totals ? money(totals.total) : "—"}</strong>
        </span>
      </div>
    </div>
  );
}

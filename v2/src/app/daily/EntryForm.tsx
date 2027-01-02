import { lazy, Suspense, useMemo, useState, type ReactNode } from "react";
import { useBook, useWorkspace } from "../../data/hooks";
import { itemDefaultCost, itemRowTotals, paymentDue } from "../../engine/daily-reports";
import { lastBillAmount } from "../../engine/bills";
import { object } from "../../engine/validation";
import { parseQty } from "../../lib/qty";
import { formatMoney } from "../../lib/money";
import { DateInput } from "../../ui/DateInput";
import { AmountBox } from "./AmountBox";
import { CategoryField } from "./CategoryField";
import { FormField } from "./FormField";
import { ItemRows } from "./ItemRows";
import { JournalStrip } from "./JournalStrip";
import { MethodField, TransferFields } from "./MoneyFields";
import { PersonDrawer } from "./PersonDrawer";
import { PersonField } from "./PersonField";
const ItemDrawer = lazy(() => import("../books/ItemDrawer").then(m => ({ default: m.ItemDrawer })));
import {
  buying,
  itemsMode,
  needsPerson,
  newRow,
  personKinds,
  pricePaisa,
  quickKinds,
  type FormDraft,
} from "./draft";
import { money } from "./shared";

/** Which errors a change answers: typing an amount clears "Enter an amount", and so on. */
const answers: Partial<Record<keyof FormDraft, string[]>> = {
  amount: ["amount"],
  rows: ["items", "item", "qty"],
  mode: ["amount", "items", "item", "qty"],
  category: ["category"],
  method: ["account", "person"],
  account: ["account", "category"],
  to: ["to"],
  person: ["person"],
  date: ["date"],
  memo: ["memo"],
};
/** The fields of an entry, in the order its type needs them. What was typed lives in the page or drawer around it. */
export function EntryForm({
  value: q,
  onChange,
  onSubmit,
  errors = {},
  onErrors,
  busy = false,
  editing = false,
  id = "entry-form",
  journal = true,
}: {
  value: FormDraft;
  onChange: (q: FormDraft) => void;
  onSubmit: () => void;
  errors?: Record<string, string>;
  busy?: boolean;
  editing?: boolean;
  id?: string;
  /** Called with the errors that are left once a change answers some of them. */
  onErrors?: (errors: Record<string, string>) => void;
  /** Show the journal under the fields. Quick entry shows it beside Post entry instead. */
  journal?: boolean;
}) {
  const book = useBook(b => b)!,
    { book: writes } = useWorkspace();
  const [newPerson, setNewPerson] = useState(false),
    [newItem, setNewItem] = useState<string | null>(null);
  const patch = (values: Partial<FormDraft>) => {
    onChange({ ...q, ...values });
    const cleared = Object.keys(values).flatMap(k => answers[k as keyof FormDraft] ?? []);
    if (onErrors && cleared.some(k => errors[k]))
      onErrors(Object.fromEntries(Object.entries(errors).filter(([k]) => !cleared.includes(k))));
  };
  const kind = personKinds[q.kind];
  const ordinary = quickKinds.includes(q.kind),
    itemMode = itemsMode(q);
  const selling = q.kind === "sale" || q.kind === "sale_return";
  const category = (selling && !itemMode) || q.kind === "expense";
  // What this payment can clear on its own date. While editing, the payment itself is left out.
  const due = useMemo(
    () => paymentDue(book, q.kind, q.person, q.date, editing ? q.id : undefined),
    [book, q.kind, q.person, q.date, q.id, editing],
  );
  const lastBill = q.bill ? lastBillAmount(book, q.bill.id) : null;
  let totals: ReturnType<typeof itemRowTotals> | null = null;
  try {
    totals = itemRowTotals(
      q.rows.map(r =>
        buying(q.kind) && r.total !== undefined
          ? { qtyMilli: parseQty(r.qty), price: 0, amount: pricePaisa(r.total) }
          : { qtyMilli: parseQty(r.qty), price: pricePaisa(r.price) },
      ),
    );
  } catch {
    /* Incomplete rows have no financial total. */
  }
  function selectItem(key: string, item: string) {
    const current = writes?.getSnapshot() ?? book,
      it = current.items.get(item);
    const price = it ? (buying(q.kind) ? itemDefaultCost(current, item, q.date) : it.sale_price) : 0;
    patch({
      rows: q.rows.map(r =>
        r.key === key ? { ...r, item, qty: r.qty || "1", price: formatMoney(price), total: undefined } : r,
      ),
    });
  }

  // A return of a known sale stays with that sale's customer; a cash sale has none, so it is paid back in money.
  const sale = q.kind === "sale_return" && q.sale ? book.entries.get(q.sale) : undefined,
    soldTo = sale ? object(sale.input).person_id : null;
  const dateField = (
    <FormField
      label="Date"
      error={errors.date}
      side={!editing && q.date !== book.today ? <span className="tone-warn">Not today</span> : undefined}
    >
      <DateInput friendly value={q.date} label="Date" onValueChange={date => patch({ date })} />
    </FormField>
  );
  const noteField = (full: boolean) => (
    <FormField label="Note" optional full={full} error={errors.memo}>
      <input
        className="ctl"
        maxLength={200}
        autoComplete="off"
        placeholder={
          q.kind === "expense" || q.kind === "purchase"
            ? "Optional, like a bill number"
            : "Optional, like who or what it was for"
        }
        value={q.memo}
        onChange={e => patch({ memo: e.target.value })}
      />
    </FormField>
  );
  const personField =
    (sale && soldTo) || (needsPerson(q) && kind) ? (
      <PersonField
        q={q}
        book={book}
        sale={sale}
        soldTo={soldTo}
        due={due}
        error={errors.person}
        patch={patch}
        onNew={() => setNewPerson(true)}
      />
    ) : null;
  const parts: ReactNode[] = [];
  if (!ordinary)
    parts.push(
      <p key="journal-note" className="meta full">
        Change the date or note here. <a href={`/journal?entry=${q.id}`}>Open journal</a> for the full entry.
      </p>,
      <div key="d">{dateField}</div>,
      <div key="n">{noteField(false)}</div>,
    );
  else {
    if (itemMode)
      parts.push(
        <ItemRows
          key="items"
          q={q}
          book={book}
          sale={sale}
          totals={totals}
          error={errors.items}
          patch={patch}
          onSelect={selectItem}
          onNew={setNewItem}
        />,
      );
    else
      parts.push(
        <FormField
          key="amount"
          label="Amount"
          error={errors.amount}
          side={
            selling ? (
              <button
                type="button"
                className="linkish"
                onClick={() => patch({ mode: "items", rows: q.rows.length ? q.rows : [newRow()] })}
              >
                {q.kind === "sale" ? "Sell items" : "Return items"}
              </button>
            ) : due ? (
              <button type="button" className="linkish" onClick={() => patch({ amount: formatMoney(due) })}>
                Fill {money(due)} due
              </button>
            ) : lastBill && !q.amount ? (
              <button
                type="button"
                className="linkish"
                onClick={() => patch({ amount: formatMoney(lastBill) })}
              >
                Last month {money(lastBill)}
              </button>
            ) : undefined
          }
        >
          <AmountBox autoFocus={!editing} value={q.amount} onChange={amount => patch({ amount })} />
        </FormField>,
      );
    if (q.kind === "transfer")
      parts.push(
        <div key="date">{dateField}</div>,
        <TransferFields key="accounts" q={q} book={book} errors={errors} patch={patch} />,
        <div key="note" className="full">
          {noteField(true)}
        </div>,
      );
    else {
      parts.push(
        <div key="method">
          <MethodField
            q={q}
            book={book}
            sale={sale}
            soldTo={soldTo}
            totals={totals}
            editing={editing}
            error={errors.account}
            patch={patch}
          />
        </div>,
      );
      if (category)
        parts.push(<CategoryField key="cat" q={q} book={book} error={errors.category} patch={patch} />);
      if (itemMode)
        parts.push(
          <div key="date">{dateField}</div>,
          ...(personField
            ? [<div key="person">{personField}</div>, <div key="note">{noteField(false)}</div>]
            : [
                <div key="note" className="full">
                  {noteField(true)}
                </div>,
              ]),
        );
      else if (personField)
        parts.push(
          <div key="person">{personField}</div>,
          <div key="date">{dateField}</div>,
          <div key="note" className="full">
            {noteField(true)}
          </div>,
        );
      else parts.push(<div key="date">{dateField}</div>, <div key="note">{noteField(false)}</div>);
    }
  }
  return (
    <div className="entry-form-box">
      <form
        id={id}
        className="entry-form"
        aria-label="Entry details"
        onSubmit={e => {
          e.preventDefault();
          if (!busy) onSubmit();
        }}
        onKeyDown={e => {
          if (
            e.key === "Enter" &&
            !e.nativeEvent.isComposing &&
            e.target instanceof HTMLInputElement &&
            !e.target.closest("[cmdk-root]") &&
            !document.querySelector("[cmdk-list]")
          ) {
            e.preventDefault();
            if (!busy) onSubmit();
          }
        }}
      >
        {errors.form && (
          <p className="error full" role="alert">
            {errors.form}
          </p>
        )}
        {parts}
        {journal && ordinary && (
          <div className="full">
            <JournalStrip q={q} editing={editing} />
          </div>
        )}
      </form>
      {newPerson && (
        <PersonDrawer kind={kind} onClose={() => setNewPerson(false)} onSaved={person => patch({ person })} />
      )}
      {newItem && (
        <Suspense fallback={null}>
          <ItemDrawer onClose={() => setNewItem(null)} onSaved={id => selectItem(newItem, id)} />
        </Suspense>
      )}
    </div>
  );
}

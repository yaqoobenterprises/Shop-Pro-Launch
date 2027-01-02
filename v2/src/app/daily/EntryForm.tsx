import {
  cloneElement,
  lazy,
  Suspense,
  useId,
  useMemo,
  useState,
  type CSSProperties,
  type ReactElement,
  type ReactNode,
} from "react";
import * as Popover from "@radix-ui/react-popover";
import { Plus, X } from "lucide-react";
import { useBook, useWorkspace } from "../../data/hooks";
import type { Book } from "../../engine/book";
import {
  biggestSale,
  itemDefaultCost,
  itemRowTotals,
  lowestCash,
  paymentDue,
  peopleSummary,
  popularAccounts,
  previewDraft,
} from "../../engine/daily-reports";
import { accountBalances, stockOnHand } from "../../engine/reports";
import { lastBillAmount } from "../../engine/bills";
import { object } from "../../engine/validation";
import { parseQty } from "../../lib/qty";
import { formatMoney, parseAmount } from "../../lib/money";
import { Button } from "../../ui/Button";
import { DateInput } from "../../ui/DateInput";
import { Menu } from "../../ui/Menu";
import { Picker } from "../../ui/Picker";
import { PersonAvatar } from "../PersonAvatar";
import { PersonDrawer, personLabels } from "./PersonDrawer";
const ItemDrawer = lazy(() => import("../books/ItemDrawer").then(m => ({ default: m.ItemDrawer })));
import {
  buying,
  canCredit,
  itemsMode,
  needsPerson,
  newRow,
  personKinds,
  pricePaisa,
  quickKinds,
  toDraft,
  withTotal,
  type FormDraft,
  type ItemRow,
} from "./draft";
import { money } from "./shared";

/** One field: its label on the left of the label row, a short hint or the error on the right,
 *  so an error never pushes the form down. */
function F({
  label,
  side,
  error,
  full,
  optional,
  group,
  children,
}: {
  label: string;
  side?: ReactNode;
  error?: string;
  full?: boolean;
  optional?: boolean;
  group?: boolean;
  children: ReactElement<Record<string, unknown>>;
}) {
  const id = useId(),
    cid = `${id}c`,
    eid = `${id}e`;
  return (
    <div className={`f${full ? " full" : ""}${error ? " err" : ""}`}>
      <div className="f-head">
        <span className="f-lbl">
          <label id={`${id}l`} htmlFor={group ? undefined : cid}>
            {label}
          </label>
          {optional && <em> optional</em>}
        </span>
        {error ? (
          <span className="f-err" id={eid} role="alert">
            {error}
          </span>
        ) : side ? (
          <span className="f-side">{side}</span>
        ) : null}
      </div>
      {cloneElement(children, {
        id: cid,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": error ? eid : undefined,
        ...(group ? { "aria-labelledby": `${id}l` } : {}),
      })}
    </div>
  );
}

type ChoiceOption = {
  key: string;
  label: string;
  sub?: string;
  pressed: boolean;
  onPick?: () => void;
  menu?: { label: string; onSelect: () => void }[];
};
/** Options that fit on one line, each the same width. The white thumb slides under the chosen one in CSS. */
function Choice({
  options,
  large,
  ...aria
}: {
  options: ChoiceOption[];
  large?: boolean;
  id?: string;
  "aria-labelledby"?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}) {
  const at = options.findIndex(o => o.pressed);
  return (
    <div
      {...aria}
      role="group"
      className={`choice${large ? " lg" : ""}`}
      style={{ "--n": options.length, "--i": Math.max(at, 0) } as CSSProperties}
    >
      {at >= 0 && <span className="thumb" aria-hidden="true" />}
      {options.map(o => {
        const body = (
          <>
            <span>{o.label}</span>
            {o.sub && (
              <>
                {" "}
                <small className="number">{o.sub}</small>
              </>
            )}
          </>
        );
        return o.menu ? (
          <Menu
            key={o.key}
            items={o.menu}
            trigger={
              <button type="button" aria-haspopup="menu">
                {body}
              </button>
            }
          />
        ) : (
          <button key={o.key} type="button" aria-pressed={o.pressed} onClick={o.onPick}>
            {body}
          </button>
        );
      })}
    </div>
  );
}

/** The journal the entry will post, worked out live. Before an amount is typed the account names
 *  still show (worked out with a 1 paisa stand-in), with dashes instead of figures. */
export function useJournal(book: Book, q: FormDraft, editing = false) {
  return useMemo(() => {
    try {
      return { real: true, ...previewDraft(book, toDraft(q), editing) };
    } catch {
      /* Not complete yet. */
    }
    if (!itemsMode(q) && !parseAmount(q.amount).ok)
      try {
        return { real: false, ...previewDraft(book, toDraft({ ...q, amount: "0.01" }), editing) };
      } catch {
        /* Still missing an account or person. */
      }
    return null;
  }, [book, q, editing]);
}

/** Two lines, the first debit and the first credit; "+2 more" opens the whole entry. */
export function JournalStrip({ q, editing = false }: { q: FormDraft; editing?: boolean }) {
  const book = useBook(b => b)!,
    j = useJournal(book, q, editing);
  const name = (l: { account_id: string; person_id?: string | null }) => {
    const a = book.accounts.get(l.account_id)?.name ?? "",
      p = l.person_id ? book.people.get(l.person_id)?.name : "";
    return p ? (
      <>
        <b>{a}</b> · {p}
      </>
    ) : (
      <b>{a}</b>
    );
  };
  // One row per account (and person): an item sale's per-item lines add up to Sales and Stock.
  const merged = useMemo(() => {
    const rows = new Map<
      string,
      { account_id: string; person_id?: string | null; debit: number; credit: number }
    >();
    for (const l of j?.lines ?? []) {
      const key = `${l.account_id}|${l.person_id ?? ""}`,
        row = rows.get(key) ?? { account_id: l.account_id, person_id: l.person_id, debit: 0, credit: 0 };
      row.debit += l.debit;
      row.credit += l.credit;
      rows.set(key, row);
    }
    return [...rows.values()];
  }, [j]);
  // The main lines: the biggest debit and credit, money and people's accounts first on a tie.
  const rank = (l: { account_id: string; person_id?: string | null }) => {
    const a = book.accounts.get(l.account_id);
    return a?.role === "cash" || a?.role === "bank" || a?.control || l.person_id ? 0 : 1;
  };
  const top = (side: "debit" | "credit") =>
    merged.filter(l => l[side]).sort((a, b) => b[side] - a[side] || rank(a) - rank(b))[0];
  const dr = top("debit"),
    cr = top("credit"),
    lines = [...merged].sort(
      (a, b) => (a === dr ? -2 : a === cr ? -1 : 0) - (b === dr ? -2 : b === cr ? -1 : 0),
    ),
    more = merged.length - (dr ? 1 : 0) - (cr ? 1 : 0);
  const figure = (v: number) => (j?.real ? formatMoney(v, { rs: true }) : "—");
  return (
    <div className={`ledger-wrap${j?.real ? "" : " empty"}`} aria-label="Journal preview" role="group">
      <div className="ledger" aria-live="polite">
        <span className="s">Dr</span>
        <span className="a">{dr ? name(dr) : "Fills in as you type"}</span>
        <span className="v number">{dr ? figure(dr.debit) : "—"}</span>
        <span className="s">Cr</span>
        <span className="a">{cr ? name(cr) : "Fills in as you type"}</span>
        <span className="v number">{cr ? figure(cr.credit) : "—"}</span>
      </div>
      {j && more > 0 ? (
        <Popover.Root>
          <Popover.Trigger asChild>
            <button type="button" className="ledger-more">
              +{more} more
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              className="popover journal-pop"
              side="top"
              align="end"
              sideOffset={8}
              aria-label="Whole journal"
            >
              <table>
                <thead>
                  <tr>
                    <th>Account</th>
                    <th className="numeric">Debit (Rs)</th>
                    <th className="numeric">Credit (Rs)</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l, i) => (
                    <tr key={i}>
                      <td>{name(l)}</td>
                      <td className="numeric">{l.debit ? (j.real ? formatMoney(l.debit) : "—") : ""}</td>
                      <td className="numeric">{l.credit ? (j.real ? formatMoney(l.credit) : "—") : ""}</td>
                    </tr>
                  ))}
                </tbody>
                {j.real && (
                  <tfoot>
                    <tr>
                      <td>Dr = Cr</td>
                      <td className="numeric">{formatMoney(j.debit)}</td>
                      <td className="numeric">{formatMoney(j.credit)}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      ) : (
        j?.real && <span className="ledger-bal">Dr = Cr</span>
      )}
    </div>
  );
}

/** What a buying row comes to while its own total has not been typed. */
const rowTotal = (r: ItemRow) => {
  try {
    return formatMoney(itemRowTotals([{ qtyMilli: parseQty(r.qty), price: pricePaisa(r.price) }]).total);
  } catch {
    return "";
  }
};
const outKinds = ["expense", "purchase", "pay", "owner_out", "loan_out"];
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
  const stock = useMemo(() => stockOnHand(book, q.date), [book, q.date]);
  const people = useMemo(() => peopleSummary(book, q.date), [book, q.date]);
  const balances = useMemo(
    () => new Map(accountBalances(book, q.date).map(a => [a.account_id, a.balance])),
    [book, q.date],
  );
  const person = people.rows.find(p => p.person.id === q.person),
    kind = personKinds[q.kind];
  const ordinary = quickKinds.includes(q.kind),
    itemMode = itemsMode(q);
  const selling = q.kind === "sale" || q.kind === "sale_return",
    returning = q.kind === "sale_return" || q.kind === "purchase_return";
  const category = (selling && !itemMode) || q.kind === "expense";
  const accounts = popularAccounts(book, q.kind === "expense" ? "expense" : "income");
  const cash = book.roleAccount("cash");
  const banks = [...book.accounts.values()]
    .filter(a => a.role === "bank" && (!a.archived_at || a.id === q.account || a.id === q.to))
    .sort((a, b) => a.code - b.code);
  // What this payment can clear on its own date. While editing, the payment itself is left out.
  const due = useMemo(
    () => paymentDue(book, q.kind, q.person, q.date, editing ? q.id : undefined),
    [book, q.kind, q.person, q.date, q.id, editing],
  );
  const paying = ["receive", "pay", "loan_out"].includes(q.kind),
    typed = paying ? parseAmount(q.amount) : null,
    extra = typed?.ok && person ? Math.max(0, typed.paisa - due) : 0;
  const advance =
    q.kind === "sale"
      ? person?.customerAdvance
      : q.kind === "purchase" || q.kind === "expense"
        ? person?.supplierAdvance
        : 0;
  const bal = (id: string) => money(balances.get(id) ?? 0);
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
  const setRow = (key: string, change: Partial<ItemRow>) =>
    patch({ rows: q.rows.map(r => (r.key === key ? withTotal({ ...r, ...change }) : r)) });
  // A refund by amount has no sale to check against, so an unusually big one is pointed out, never blocked.
  const refund = q.kind === "sale_return" && !itemMode ? parseAmount(q.amount) : null;
  const biggest = useMemo(
    () => (q.kind === "sale_return" && q.category ? biggestSale(book, q.category, q.date) : 0),
    [book, q.kind, q.category, q.date],
  );
  const bigRefund = !!refund?.ok && refund.paisa > biggest;

  // Cash paid out that is not there shows while typing; saving asks once more.
  const cashOut = q.method === "cash" && (outKinds.includes(q.kind) || q.kind === "sale_return"),
    low = useMemo(
      () => (cashOut ? lowestCash(book, q.date, editing ? q.id : undefined).low : 0),
      [book, cashOut, q.date, q.id, editing],
    );
  const paidOut = itemMode
      ? (totals?.total ?? 0)
      : cashOut
        ? (p => (p.ok ? p.paisa : 0))(parseAmount(q.amount))
        : 0,
    cashLeft = cashOut && paidOut > 0 ? low - paidOut : 0;

  // A return of a known sale stays with that sale's customer; a cash sale has none, so it is paid back in money.
  const sale = q.kind === "sale_return" && q.sale ? book.entries.get(q.sale) : undefined,
    soldTo = sale ? object(sale.input).person_id : null;
  /* Cash, then up to two banks as their own buttons; a third bank or more sits behind "Other bank". */
  const shownBank = banks.find(b => q.method === "bank" && b.id === q.account) ?? banks[0];
  const bankSlots = banks.length <= 2 ? banks : [shownBank!];
  const method: ChoiceOption[] = [
    {
      key: "cash",
      label: "Cash",
      sub: bal(cash.id),
      pressed: q.method === "cash",
      onPick: () => patch({ method: "cash", account: cash.id }),
    },
    ...bankSlots.map(b => ({
      key: b.id,
      label: b.name,
      sub: bal(b.id),
      pressed: q.method === "bank" && q.account === b.id,
      onPick: () => patch({ method: "bank" as const, account: b.id }),
    })),
    ...(banks.length > 2
      ? [
          {
            key: "other",
            label: "Other bank",
            pressed: false,
            menu: banks
              .filter(b => b.id !== shownBank!.id && !b.archived_at)
              .map(b => ({
                label: `${b.name} · ${bal(b.id)}`,
                onSelect: () => patch({ method: "bank" as const, account: b.id }),
              })),
          },
        ]
      : []),
    ...(canCredit(q.kind) && (!sale || soldTo)
      ? [
          {
            key: "credit",
            label: returning ? "Their account" : "Credit",
            sub: returning ? "Their balance" : "Pay later",
            pressed: q.method === "credit",
            onPick: () => patch({ method: "credit" as const, account: "" }),
          },
        ]
      : []),
  ];
  const moneyAccounts = [cash, ...banks.filter(b => !b.archived_at || b.id === q.account || b.id === q.to)];
  const other = (id: string) => moneyAccounts.find(a => a.id !== id)?.id ?? "";
  const moneyChoice = (side: "account" | "to"): ChoiceOption[] =>
    moneyAccounts.map(a => ({
      key: a.id,
      label: a.role === "cash" ? "Cash" : a.name,
      sub: bal(a.id),
      pressed: q[side] === a.id,
      onPick: () =>
        patch(
          side === "account"
            ? { account: a.id, to: q.to === a.id ? other(a.id) : q.to }
            : { to: a.id, account: q.account === a.id ? other(a.id) : q.account },
        ),
    }));
  const moneyField = (side: "account" | "to") =>
    moneyAccounts.length <= 3 ? (
      <Choice options={moneyChoice(side)} />
    ) : (
      <Picker
        label={side === "account" ? "Choose from account" : "Choose to account"}
        value={q[side]}
        onValueChange={v => patch({ [side]: v })}
        options={moneyAccounts.map(a => ({ value: a.id, label: a.name, meta: bal(a.id) }))}
        showMeta
      />
    );

  const first = person?.person.name.split(" ")[0] ?? "";
  const personSide = !person
    ? undefined
    : paying && !due
      ? q.kind === "loan_out"
        ? "Nothing owed on this loan"
        : "No dues, saved as advance"
      : extra
        ? `${money(extra)} ${q.kind === "loan_out" ? "more than the loan" : "extra, kept as advance"}`
        : q.method === "credit" && advance
          ? `Advance ${money(advance)} used first`
          : returning && q.method === "credit"
            ? q.kind === "sale_return"
              ? `Reduces what ${first} owes`
              : `Reduces what you owe ${first}`
            : q.method === "credit" && q.kind === "sale"
              ? `Adds to what ${first} owes`
              : q.method === "credit" && (q.kind === "expense" || q.kind === "purchase")
                ? "Adds to what you owe"
                : undefined;
  const personField =
    sale && soldTo ? (
      <F
        label={personLabels.customer}
        error={errors.person}
        side={personSide ?? `From sale ${sale.no ? `#${sale.no}` : "waiting to sync"}`}
      >
        <input className="ctl" readOnly value={book.people.get(String(soldTo))?.name ?? ""} />
      </F>
    ) : needsPerson(q) && kind ? (
      <F
        label={personLabels[kind]}
        error={errors.person}
        side={personSide && <span title={personSide}>{personSide}</span>}
      >
        <Picker
          label={`Choose ${kind}`}
          value={q.person}
          onValueChange={person => patch({ person })}
          addLabel={`New ${kind}`}
          onAdd={() => setNewPerson(true)}
          showMeta
          options={people.rows
            .filter(r => r.person.kind === kind && (!r.person.archived_at || r.person.id === q.person))
            .map(r => ({
              value: r.person.id,
              label: r.person.name,
              icon: <PersonAvatar person={r.person} size={24} />,
              meta: r.balance
                ? `${money(Math.abs(r.balance))} ${r.balance > 0 ? "due" : "owed"}`
                : (r.person.phone ?? ""),
            }))}
        />
      </F>
    ) : null;
  const dateField = (
    <F
      label="Date"
      error={errors.date}
      side={!editing && q.date !== book.today ? <span className="tone-warn">Not today</span> : undefined}
    >
      <DateInput friendly value={q.date} label="Date" onValueChange={date => patch({ date })} />
    </F>
  );
  const noteField = (full: boolean) => (
    <F label="Note" optional full={full} error={errors.memo}>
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
    </F>
  );
  const methodLabel = returning
    ? q.kind === "sale_return"
      ? "Refund from"
      : "Refund into"
    : outKinds.includes(q.kind)
      ? "Paid from"
      : "Received in";
  const methodField = (
    <F
      label={methodLabel}
      error={errors.account}
      group
      side={
        cashLeft < 0 ? (
          <span className="tone-warn" role="status">
            Cash would be {money(cashLeft)}
          </span>
        ) : undefined
      }
    >
      <Choice large={!itemMode} options={method} />
    </F>
  );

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
        <div key="items" className={`items full${errors.items ? " err" : ""}`}>
          <div className="f-head">
            <span className="f-lbl">Items</span>
            {errors.items ? (
              <span className="f-err" role="alert">
                {errors.items}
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
                  onValueChange={v => selectItem(r.key, v)}
                  addLabel="New item"
                  onAdd={() => setNewItem(r.key)}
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
        </div>,
      );
    else
      parts.push(
        <F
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
        </F>,
      );
    if (q.kind === "transfer")
      parts.push(
        <div key="date">{dateField}</div>,
        <F key="from" label="From" group error={errors.account ?? errors.category}>
          {moneyField("account")}
        </F>,
        <F key="to" label="To" group error={errors.to}>
          {moneyField("to")}
        </F>,
        <div key="note" className="full">
          {noteField(true)}
        </div>,
      );
    else {
      parts.push(<div key="method">{methodField}</div>);
      if (category) {
        const current = accounts.find(a => a.id === q.category),
          top = accounts.slice(0, 3);
        const shown = !current || top.some(a => a.id === current.id) ? top : [...top.slice(0, 2), current];
        parts.push(
          <F
            key="cat"
            full
            group
            label={selling ? "Income account" : "Expense account"}
            error={errors.category}
            side={
              bigRefund ? (
                <span className="tone-warn" role="status">
                  Bigger than any sale in 30 days
                </span>
              ) : undefined
            }
          >
            <div className="chips">
              {shown.map(a => (
                <button
                  type="button"
                  className="chip"
                  key={a.id}
                  aria-pressed={q.category === a.id}
                  onClick={() => patch({ category: a.id })}
                >
                  {a.name}
                </button>
              ))}
              <Picker
                className="chip-pick"
                display="All accounts"
                label={selling ? "Choose income account" : "Choose expense account"}
                value={q.category}
                onValueChange={category => patch({ category })}
                options={accounts.map(a => ({ value: a.id, label: a.name, meta: String(a.code) }))}
              />
            </div>
          </F>,
        );
      }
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

/** The amount: "Rs", the figure, and while a sum like 500+250 or 3x150 is typed, its result. */
function AmountBox({
  value,
  onChange,
  autoFocus,
  ...aria
}: {
  value: string;
  onChange: (v: string) => void;
  autoFocus?: boolean;
  id?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}) {
  const parsed = parseAmount(value),
    sum = /[+*/x×]|\d\s*-/i.test(value) && parsed.ok;
  return (
    <div className="amt">
      <span className="pre" aria-hidden="true">
        Rs
      </span>
      <input
        {...aria}
        className="number"
        inputMode="decimal"
        autoComplete="off"
        placeholder="0"
        autoFocus={autoFocus}
        value={value}
        onChange={e => onChange(e.target.value)}
        onBlur={() => {
          if (parsed.ok) onChange(formatMoney(parsed.paisa));
        }}
      />
      <span className={`calc number${sum ? " on" : ""}`} aria-live="polite">
        {sum && parsed.ok ? `= ${money(parsed.paisa)}` : ""}
      </span>
    </div>
  );
}

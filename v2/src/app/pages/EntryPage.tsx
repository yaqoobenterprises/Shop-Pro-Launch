import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  Flag,
  HandCoins,
} from "lucide-react";
import { useBook, useWorkspace } from "../../data/hooks";
import type { Book } from "../../engine/book";
import type { Entry, EntryKind } from "../../engine/types";
import { object } from "../../engine/validation";
import { pendingCount, profitSummary, itemDefaultCost, paymentDue } from "../../engine/daily-reports";
import { formatMoney } from "../../lib/money";
import { billAmount, billEntry, monthName } from "../../engine/bills";
import { compare } from "../../engine/indexes";
import { Button } from "../../ui/Button";
import { Segmented } from "../../ui/Segmented";
import { Menu } from "../../ui/Menu";
import { RollingFigure } from "../../ui/RollingFigure";
import { toast } from "../../ui/Toast";
import { Link } from "../navigation";
import { describeEntry, kindLabels } from "../describe";
import { EntryForm } from "../daily/EntryForm";
import { JournalStrip } from "../daily/JournalStrip";
import { entryError } from "../daily/EntryDrawer";
import {
  followToday,
  freshDraft,
  newRow,
  moreKinds,
  personKinds,
  primaryKinds,
  quickKinds,
  returnOf,
  toDraft,
  type FormDraft,
} from "../daily/draft";
import { useSaveChecks } from "../daily/SaveChecks";
import { UnfinishedNote } from "../daily/UnfinishedNote";
import { draftsOf, useSavedDraft } from "../daily/saved-draft";
import {
  EntryNumber,
  HeaderActions,
  NotSavedTag,
  PendingNote,
  entryTime,
  money,
  useChanged,
  useFollowToday,
  useQuery,
} from "../daily/shared";

/** Quick entry fits one laptop screen: the form on the left, today on the right. Only the Today
 *  list and a long item list scroll, inside their cards; the page itself never does. */
export default function EntryPage() {
  const book = useBook(b => b)!,
    { book: writes, store } = useWorkspace(),
    { params, set } = useQuery();
  const linked = ["person", "due", "method", "item", "mode", "sale", "bill", "month"].some(k =>
    params.has(k),
  );
  // Opened without saying which type: the form that was left last, if there is one.
  const [left] = useState(() => (linked || params.has("kind") ? null : draftsOf(store).latest()));
  const selected = (params.get("kind") ?? left) as EntryKind,
    kind = quickKinds.includes(selected) ? selected : "sale";
  // A link names only the person. "due" asks for what they owe on the entry's own date, worked out here and never carried in the link.
  const named = book.people.get(params.get("person") ?? ""),
    person = named && named.kind === personKinds[kind] ? named.id : "",
    fillDue = !!person && params.get("due") === "1";
  const method = params.get("method"),
    itemId = params.get("item"),
    mode = params.get("mode");
  const dueText = (date: string, from = book) => {
    const due = fillDue ? paymentDue(from, kind, person, date) : 0;
    return due ? formatMoney(due) : "";
  };
  const returnSale = params.get("sale") ? book.entries.get(params.get("sale")!) : undefined;
  const bill = params.get("bill") ? book.bills.get(params.get("bill")!) : undefined,
    billMonth = params.get("month") ?? "";
  const prefill = (date = book.today) => {
    if (kind === "sale_return" && returnSale?.kind === "sale" && !returnSale.deleted_at)
      return returnOf(book, returnSale);
    const fresh = {
        ...freshDraft(book, kind, date),
        person,
        ...(method === "credit" ? { method: "credit" as const, account: "" } : {}),
      },
      item = itemId ? book.items.get(itemId) : null;
    if (["sale", "purchase", "sale_return", "purchase_return"].includes(kind) && (mode === "items" || item)) {
      fresh.mode = "items";
      if (!fresh.rows.length) fresh.rows = [newRow()];
    }
    if (item)
      fresh.rows = [
        {
          key: crypto.randomUUID(),
          item: item.id,
          qty: "1",
          price: formatMoney(
            kind === "purchase" || kind === "purchase_return"
              ? itemDefaultCost(book, item.id, date)
              : item.sale_price,
          ),
        },
      ];
    if (fillDue) fresh.amount = dueText(date);
    // Recording a monthly bill: its account, who it is owed to, its amount and month, all filled in.
    if (
      kind === "expense" &&
      bill &&
      /^\d{4}-\d{2}$/.test(billMonth) &&
      !billEntry(book, bill.id, billMonth)
    ) {
      const due = billAmount(bill, billMonth);
      Object.assign(fresh, {
        category: bill.expense_account_id,
        memo: `${bill.name}, ${monthName(billMonth)}`,
        bill: { id: bill.id, month: billMonth },
        ...(bill.person_id ? { method: "credit" as const, account: "", person: bill.person_id } : {}),
        ...(due !== null ? { amount: formatMoney(due) } : {}),
      });
    }
    return fresh;
  };
  const [q, setQ] = useState(() => (linked ? null : draftsOf(store).restore(book, kind)) ?? prefill()),
    saved = useSavedDraft(q, linked),
    [back, setBack] = useState(false);
  const [busy, setBusy] = useState(false),
    [errors, setErrors] = useState<Record<string, string>>({}),
    guard = useRef(false);
  const [posted, setPosted] = useState<string | null>(null),
    [shake, setShake] = useState(0);
  const card = useRef<HTMLElement>(null),
    checks = useSaveChecks(),
    keep = useRef(false);
  // While the amount is still the one filled in for them, it follows the date.
  const change = (next: FormDraft) =>
    setQ(old =>
      fillDue && next.date !== old.date && next.person === person && next.amount === dueText(old.date)
        ? { ...next, amount: dueText(next.date) }
        : next,
    );
  useFollowToday(book.today, q.date, date => setQ(old => ({ ...old, date })));
  useEffect(() => {
    // The link was only cleared after posting: the fresh form stays as it is.
    if (keep.current) {
      keep.current = false;
      return;
    }
    setErrors({});
    const before = linked ? null : saved.restore(book, kind);
    setBack(!!before);
    if (before) {
      setQ(before);
      return;
    }
    if (q.kind !== kind) saved.move(q);
    setQ(old => {
      const fresh = prefill(old.date);
      return { ...fresh, amount: fresh.amount || old.amount, memo: fresh.memo || old.memo };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only another type or link starts a new form; typing or a sync must not
  }, [kind, person, fillDue, method, itemId, mode, returnSale?.id, bill?.id, billMonth]);
  // Alt+1 to Alt+4 switch between the four main types.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || !/^Digit[1-4]$/.test(e.code)) return;
      e.preventDefault();
      set({ kind: primaryKinds[Number(e.code.slice(5)) - 1]! });
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [set]);
  useEffect(() => {
    if (!posted) return;
    const t = setTimeout(() => setPosted(null), 1400);
    return () => clearTimeout(t);
  }, [posted]);
  const today = useMemo(
    () =>
      [...book.entries.values()]
        .filter(e => !e.deleted_at && e.date === book.today && e.kind !== "close")
        .sort(compare)
        .reverse(),
    [book],
  );
  const totals = profitSummary(book, { from: book.today, to: book.today });
  const focusFirst = () =>
    requestAnimationFrame(() =>
      card.current?.querySelector<HTMLElement>(".amt input, .it-row .pick")?.focus(),
    );
  async function post() {
    if (guard.current || !writes) return;
    guard.current = true;
    setErrors({});
    try {
      // Midnight may have passed since the form last drew (a computer waking from sleep): "Today" means the day it is now.
      const sent = followToday(q, book.today, writes.today()),
        draft = toDraft(sent);
      if (!(await checks.check(writes.getSnapshot()!, draft))) {
        focusFirst();
        return;
      }
      setBusy(true);
      await writes.post(draft);
      saved.posted(q.kind);
      setBack(false);
      const entry = writes.getSnapshot()!.entries.get(draft.id)!;
      toast(`${kindLabels[q.kind]} · ${money(entry.amount)}`, {
        label: "Undo",
        onClick: () => {
          void writes
            .remove(draft.id)
            .then(() => toast("Undone"))
            .catch(e => toast(e.message));
        },
      });
      setPosted(entry.no ? `Posted #${entry.no}` : "Posted");
      // The link did its job. Kept, it would fill the same person or return again on the next visit.
      const used = ["person", "due", "method", "item", "mode", "sale", "bill", "month"].filter(k =>
        params.has(k),
      );
      if (used.length) {
        keep.current = !!(person || method || itemId || mode || returnSale || bill || billMonth);
        set(Object.fromEntries(used.map(k => [k, null])), true);
      }
      // A fresh form of the same type, paid the same way, on the same date.
      const next = freshDraft(writes.getSnapshot()!, q.kind, sent.date);
      setQ(
        q.method === "credit"
          ? next
          : { ...next, method: q.method, account: q.account, category: q.category },
      );
      focusFirst();
    } catch (e) {
      setErrors(entryError(e, q.kind));
      setShake(n => n + 1);
      requestAnimationFrame(() => card.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
    } finally {
      guard.current = false;
      setBusy(false);
    }
  }
  const shown = [...primaryKinds, ...(moreKinds.includes(kind as (typeof moreKinds)[number]) ? [kind] : [])];
  return (
    <>
      <HeaderActions>
        <Link className="button secondary md" href="/journal?new=1">
          Journal entry
        </Link>
      </HeaderActions>
      <div className="qe">
        <section
          ref={card}
          className={`card entry${shake ? ` shake-${shake % 2}` : ""}`}
          aria-label="New entry"
        >
          <div className="entry-top">
            <Segmented
              label="Entry kind"
              value={kind}
              disabled={busy}
              onValueChange={kind => set({ kind })}
              options={shown.map(value => ({ value, label: kindLabels[value] }))}
            />
            <Menu
              trigger={
                <button type="button" className="more-btn" disabled={busy}>
                  More types
                  <ChevronDown aria-hidden="true" />
                </button>
              }
              items={moreKinds.map(k => ({ label: kindLabels[k], onSelect: () => set({ kind: k }) }))}
            />
          </div>
          <div className="entry-body">
            {back && (
              <UnfinishedNote
                onClear={() => {
                  setBack(false);
                  setErrors({});
                  setQ(freshDraft(book, kind));
                  focusFirst();
                }}
              />
            )}
            <EntryForm
              value={q}
              onChange={change}
              onSubmit={() => void post()}
              busy={busy}
              errors={errors}
              onErrors={setErrors}
              journal={false}
            />
          </div>
          <div className="postbar">
            <div className="post-l">
              <Button
                variant="primary"
                className={`post-btn${posted ? " done" : ""}`}
                loading={busy}
                onClick={() => void post()}
              >
                {posted ? (
                  <>
                    <Check aria-hidden="true" />
                    {posted}
                  </>
                ) : (
                  "Post entry"
                )}
              </Button>
              <span className="post-hint">
                <kbd>Enter</kbd>to post
              </span>
            </div>
            <JournalStrip q={q} />
          </div>
        </section>
        <TodayCard book={book} entries={today} totals={totals} onOpen={view => set({ view })} />
        {checks.dialog}
      </div>
    </>
  );
}

const glyphs: Partial<Record<Entry["kind"], typeof Flag>> = {
  receive: HandCoins,
  transfer: ArrowLeftRight,
  opening: Flag,
};
function TodayCard({
  book,
  entries,
  totals,
  onOpen,
}: {
  book: Book;
  entries: Entry[];
  totals: { income: number; expenses: number; net: number };
  onOpen: (id: string) => void;
}) {
  const changed = useChanged(entries);
  return (
    <section className="card today" aria-labelledby="today-title">
      <div className="today-head">
        <h2 id="today-title">Today</h2>
        <span className="meta">
          {entries.length} {entries.length === 1 ? "entry" : "entries"}
        </span>
      </div>
      <div className="today-tot">
        <div className="tt">
          <span>Income</span>
          <strong className="number">
            <RollingFigure paisa={totals.income} />
          </strong>
        </div>
        <div className="tt">
          <span>Expenses</span>
          <strong className="number">
            <RollingFigure paisa={totals.expenses} />
          </strong>
        </div>
        <div className={`tt net${totals.net < 0 ? " loss" : ""}`}>
          <span>{totals.net < 0 ? "Net loss" : "Net"}</span>
          <strong className="number">
            <RollingFigure paisa={totals.net} />
          </strong>
        </div>
      </div>
      <PendingNote count={pendingCount(book, { from: book.today, to: book.today })} />
      {entries.length ? (
        <ul className="today-list">
          {entries.map(e => {
            const d = describeEntry(book, e),
              i = object(e.input),
              via = book.accounts.get(String(i.money_account_id ?? i.from_account_id ?? ""))?.name;
            const note = e.memo && e.memo !== d.title ? e.memo : "";
            const Icon =
              glyphs[e.kind] ??
              (d.flow === "in" ? ArrowDownLeft : d.flow === "out" ? ArrowUpRight : ArrowLeftRight);
            const figure = formatMoney(d.flow === "out" ? -d.amount : d.amount, { sign: d.flow !== "none" });
            return (
              <li key={e.id}>
                <button
                  type="button"
                  className={`trow${changed.has(e.id) ? " fresh" : ""}`}
                  onClick={() => onOpen(e.id)}
                  aria-label={`${e.no ? `#${e.no} ` : ""}${d.title}, ${figure} rupees`}
                >
                  <span className={`glyph${d.flow === "in" ? " in" : ""}`} aria-hidden="true">
                    <Icon />
                  </span>
                  <span className="t-main">
                    <span className="t-title">{d.title}</span>
                    <span className="t-sub">
                      <NotSavedTag id={e.id} />{" "}
                      {[entryTime(e), d.who || via, note].filter(Boolean).join("  ·  ")}
                    </span>
                  </span>
                  <span className={`t-amt number${d.flow === "none" ? " t" : ""}`}>
                    {figure}
                    <small>
                      <EntryNumber entry={e} />
                    </small>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="today-list">
          <div className="today-empty">
            <strong>No entries today</strong>Post a sale and it shows here.
          </div>
        </div>
      )}
      <div className="today-foot">
        <span className="meta">Tap an entry for its receipt</span>
        <Link className="card-link" href={`/transactions?from=${book.today}&to=${book.today}`}>
          All transactions
        </Link>
      </div>
    </section>
  );
}

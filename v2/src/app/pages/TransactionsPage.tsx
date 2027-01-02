import { PersonName } from "../PersonAvatar";
import { useEffect, useMemo, useRef, useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { useBook, useWorkspace } from "../../data/hooks";
import type { Entry } from "../../engine/types";
import { flowTotals } from "../../engine/daily-reports";
import { formatMoney } from "../../lib/money";
import { Card } from "../../ui/Card";
import { Table } from "../../ui/Table";
import { SearchInput } from "../../ui/Input";
import { Button } from "../../ui/Button";
import { PeriodPicker } from "../../ui/PeriodPicker";
import { toast } from "../../ui/Toast";
import { transactionTypes, transactionIndex, filterTransactions } from "../daily/transactions";
import { download, transactionsCsv } from "../daily/export";
import {
  EntryNumber,
  HeaderActions,
  NotSavedTag,
  PendingNote,
  dateLabel,
  entryTime,
  periodQuery,
  queryPeriod,
  useChanged,
  useQuery,
} from "../daily/shared";
type TxRow = {
  id: string;
  date: string;
  time: string;
  no: string;
  description: string;
  note: string;
  person: string;
  via: string;
  amount: string;
  entry?: Entry;
  rowKind?: "subtotal" | "final";
};
const PAGE = 100;
export default function TransactionsPage() {
  const book = useBook(b => b)!,
    { book: writes } = useWorkspace(),
    { params, set } = useQuery();
  const q = params.get("q") ?? "",
    type = params.get("type") ?? "all",
    showDeleted = params.get("deleted") === "1",
    p = queryPeriod(params, book.today);
  const [search, setSearch] = useState(q),
    input = useRef<HTMLInputElement>(null),
    timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    setSearch(q);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [q]);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        !(e.target instanceof Element && e.target.closest("input,textarea,[contenteditable]")) &&
        !document.querySelector('[role="dialog"][data-state="open"]')
      ) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, []);
  const index = useMemo(() => transactionIndex(book), [book]);
  const previous = useRef<ReturnType<typeof filterTransactions>>([]);
  const filtered = useMemo(() => {
    const next = filterTransactions(index, q, type, { from: p.from, to: p.to }, showDeleted),
      old = previous.current;
    if (old.length === next.length && next.every((r, i) => r === old[i])) return old;
    previous.current = next;
    return next;
  }, [index, q, type, p.from, p.to, showDeleted]);
  const entries = useMemo(() => filtered.map(r => r.entry), [filtered]),
    totals = useMemo(() => flowTotals(book, entries), [book, entries]);
  const allEntries = useMemo(() => index.map(r => r.entry), [index]);
  const changed = useChanged(allEntries);
  const indexedById = useMemo(() => new Map(index.map(r => [r.entry.id, r])), [index]);
  // One clean row per entry: when, what, who, how it was paid, and the amount. A click opens the receipt.
  const [shown, setShown] = useState(PAGE);
  useEffect(() => setShown(PAGE), [q, type, p.from, p.to, showDeleted]);
  const data: TxRow[] = useMemo(
    () =>
      entries.slice(0, shown).map(entry => {
        const r = indexedById.get(entry.id)!,
          i = entry.input as Record<string, unknown>;
        const via =
          book.accounts.get(String(i.money_account_id ?? i.from_account_id ?? ""))?.name ??
          (r.description.who ? "On account" : "");
        const note = entry.memo && entry.memo !== r.description.title ? entry.memo : "";
        return {
          id: entry.id,
          date: dateLabel(entry.date),
          time: entryTime(entry),
          no: "",
          description: r.description.title,
          note,
          person: r.description.who,
          via,
          amount: r.signedAmount,
          entry,
        };
      }),
    [book, entries, indexedById, shown],
  );
  const table = useMemo(
    () => (
      <Table
        label="Transactions"
        data={data}
        onRowClick={r => {
          if (r.entry && !r.entry.deleted_at) set({ view: r.entry.id });
        }}
        columns={[
          {
            key: "date",
            label: "Date",
            mobile: "meta",
            render: r => (
              <span className="tx-when">
                {r.date}
                {r.time && <small className="meta">{r.time}</small>}
              </span>
            ),
          },
          {
            key: "no",
            label: "No",
            mobile: "hide",
            render: r => (r.entry ? <EntryNumber entry={r.entry} /> : null),
          },
          {
            key: "description",
            label: "Details",
            mobile: "title",
            render: r => (
              <span
                className={`${r.entry?.deleted_at ? "deleted-entry" : ""} ${changed.has(r.id) ? "entry-arrived" : ""}`}
              >
                <strong>{r.description}</strong> <NotSavedTag id={r.entry?.id} />
                {r.note && <small className="meta tx-note">{r.note}</small>}
              </span>
            ),
          },
          {
            key: "person",
            label: "Person",
            mobile: "meta",
            render: r =>
              r.entry?.person_ids[0] && r.person ? (
                <PersonName id={r.entry.person_ids[0]} name={r.person} />
              ) : (
                r.person
              ),
          },
          { key: "via", label: "Paid by", mobile: "hide" },
          {
            key: "amount",
            label: "Amount (Rs)",
            numeric: true,
            render: r => (
              <span className={r.entry?.deleted_at ? "deleted-entry" : ""}>
                {r.amount}
                {r.entry?.deleted_at && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={e => {
                      e.stopPropagation();
                      void writes
                        ?.restore(r.entry!.id)
                        .then(() => toast("Restored"))
                        .catch(e => toast(e.message));
                    }}
                  >
                    Restore
                  </Button>
                )}
              </span>
            ),
          },
        ]}
      />
    ),
    [data, changed, writes, set],
  );
  const [filters, setFilters] = useState(false),
    narrowed = [type !== "all", showDeleted, params.has("from") || params.has("period")].filter(
      Boolean,
    ).length;
  const active = q || type !== "all" || showDeleted || params.has("from") || params.has("period");
  return (
    <div className="daily-stack">
      <HeaderActions>
        <Button onClick={() => download("transactions.csv", transactionsCsv(book, entries))}>
          Export CSV
        </Button>
      </HeaderActions>
      <div className={`daily-toolbar tx-toolbar${filters ? " open" : ""}`}>
        <div className="filter-chips">
          {transactionTypes.map(([value, label]) => (
            <button
              type="button"
              className="filter-chip"
              key={value}
              aria-pressed={type === value}
              onClick={() => set({ type: value === "all" ? null : value })}
            >
              {label}
            </button>
          ))}
        </div>
        <SearchInput
          ref={input}
          aria-label="Search transactions"
          placeholder="Search person, note or #"
          value={search}
          onChange={e => {
            const value = e.target.value;
            setSearch(value);
            if (timer.current) clearTimeout(timer.current);
            timer.current = setTimeout(() => set({ q: value || null }, true), 120);
          }}
        />
        {/* On a phone the filters sit behind this button, so the first entry is near the top. */}
        <Button className="phone-filters" aria-expanded={filters} onClick={() => setFilters(open => !open)}>
          <SlidersHorizontal aria-hidden="true" />
          Filters
          {narrowed ? (
            <span className="count" aria-label={`${narrowed} on`}>
              {narrowed}
            </span>
          ) : null}
        </Button>
        <PeriodPicker
          value={p}
          fyStartMonth={book.organization.fy_start_month}
          allDates
          onValueChange={p => set(periodQuery(p))}
        />
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={showDeleted}
            onChange={e => set({ deleted: e.target.checked ? "1" : null })}
          />
          Show deleted
        </label>
        {active && (
          <Button
            variant="ghost"
            onClick={() => {
              if (timer.current) clearTimeout(timer.current);
              setSearch("");
              set({ q: null, type: null, deleted: null, from: null, to: null, period: null });
            }}
          >
            Clear
          </Button>
        )}
      </div>
      <Card className="tx-card">
        {table}
        {entries.length > shown && (
          <Button className="tx-more" variant="ghost" onClick={() => setShown(n => n + PAGE)}>
            Show {Math.min(PAGE, entries.length - shown)} more
          </Button>
        )}
        <div className="transaction-footer">
          <span>
            {entries.length} {entries.length === 1 ? "entry" : "entries"}
          </span>
          <span className="row">
            <span className="meta">Cash and bank</span>
            <strong className="number">{flowTotal(totals.incoming, totals.outgoing)}</strong>
          </span>
        </div>
        <PendingNote count={entries.filter(e => e.pending).length} />
      </Card>
    </div>
  );
}
/** "+8,050 in · −350 out", dropping a side that is zero so day headers do not read "+3,225 · 0". */
function flowTotal(incoming: number, outgoing: number) {
  const parts = [
    incoming ? `${formatMoney(incoming, { sign: true })} in` : "",
    outgoing ? `${formatMoney(-outgoing)} out` : "",
  ].filter(Boolean);
  return parts.join(" · ") || "0";
}

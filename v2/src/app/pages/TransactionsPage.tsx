import { useEffect, useMemo, useRef, useState } from "react";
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
import { describeEntry } from "../describe";
import { transactionTypes, transactionIndex, filterTransactions, groupedTransactions } from "../daily/transactions";
import { download, transactionsCsv } from "../daily/export";
import { EntryNumber, HeaderActions, PendingNote, dateLabel, periodQuery, queryPeriod, useChanged, useQuery } from "../daily/shared";
type TxRow = { id: string; no: string; description: string; person: string; account: string; amount: string; entry?: Entry; rowKind?: "subtotal" | "final" };
export default function TransactionsPage() {
  const book = useBook(b => b)!, { book: writes } = useWorkspace(), { params, set } = useQuery();
  const q = params.get("q") ?? "", type = params.get("type") ?? "all", showDeleted = params.get("deleted") === "1", p = queryPeriod(params, book.today);
  const [search, setSearch] = useState(q), input = useRef<HTMLInputElement>(null), timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => { setSearch(q); return () => { if (timer.current) clearTimeout(timer.current); }; }, [q]);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === "/" && !(e.target instanceof Element && e.target.closest("input,textarea,[contenteditable]")) && !document.querySelector('[role="dialog"][data-state="open"]')) { e.preventDefault(); input.current?.focus(); } };
    document.addEventListener("keydown", handler); return () => document.removeEventListener("keydown", handler);
  }, []);
  const index = useMemo(() => transactionIndex(book), [book]);
  const previous = useRef<ReturnType<typeof filterTransactions>>([]);
  const filtered = useMemo(() => {
    const next = filterTransactions(index, q, type, p, showDeleted), old = previous.current;
    if (old.length === next.length && next.every((r, i) => r === old[i])) return old;
    previous.current = next; return next;
  }, [index, q, type, p.from, p.to, showDeleted]);
  const entries = useMemo(() => filtered.map(r => r.entry), [filtered]), totals = useMemo(() => flowTotals(entries), [entries]);
  const allEntries = useMemo(() => index.map(r => r.entry), [index]);
  const changed = useChanged(allEntries);
  const indexedById = useMemo(() => new Map(index.map(r => [r.entry.id, r])), [index]);
  const data: TxRow[] = useMemo(() => groupedTransactions(entries).flatMap(day => [
    { id: `day:${day.date}`, no: "", description: dateLabel(day.date), person: "", account: "", amount: flowTotal(day.incoming, day.outgoing), rowKind: "subtotal" as const },
    ...day.entries.map(entry => { const r = indexedById.get(entry.id)!; return { id: entry.id, no: "", description: r.description.title, person: r.description.who, account: r.accounts, amount: r.signedAmount, entry }; }),
  ]), [book, entries, indexedById]);
  const table = useMemo(() => <Table virtualize label="Transactions" data={data} onRowClick={r => { if (r.entry && !r.entry.deleted_at) set({ edit: r.entry.id }); }} columns={[
      { key: "no", label: "No", mobile: "hide", render: r => r.entry ? <EntryNumber entry={r.entry} /> : null },
      { key: "description", label: "Description", mobile: "title", render: r => <span className={`${r.entry?.deleted_at ? "deleted-entry" : ""} ${changed.has(r.id) ? "entry-arrived" : ""}`}><strong>{r.description}</strong>{r.entry && <small className="meta">{describeEntry(book, r.entry).sub}</small>}</span> },
      { key: "person", label: "Person", mobile: "meta" }, { key: "account", label: "Account" },
      { key: "amount", label: "Amount (Rs)", numeric: true, render: r => <span className={r.entry?.deleted_at ? "deleted-entry" : ""}>{r.amount}{r.entry?.deleted_at && <Button size="sm" variant="ghost" onClick={e => { e.stopPropagation(); void writes?.restore(r.entry!.id).then(() => toast("Restored")).catch(e => toast(e.message)); }}>Restore</Button>}</span> },
    ]} />, [book, data, changed, writes, set]);
  const active = q || type !== "all" || showDeleted || params.has("from") || params.has("period");
  return <div className="daily-stack">
    <HeaderActions><Button onClick={() => download("transactions.csv", transactionsCsv(book, entries))}>Export CSV</Button></HeaderActions>
    <div className="daily-toolbar"><div className="filter-chips">{transactionTypes.map(([value, label]) => <button type="button" className="filter-chip" key={value} aria-pressed={type === value} onClick={() => set({ type: value === "all" ? null : value })}>{label}</button>)}</div>
      <SearchInput ref={input} aria-label="Search transactions" placeholder="Search person, note or #" value={search} onChange={e => { const value = e.target.value; setSearch(value); if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => set({ q: value || null }, true), 120); }} />
      <PeriodPicker value={p} fyStartMonth={book.organization.fy_start_month} allDates onValueChange={p => set(periodQuery(p))} />
      <label className="checkbox-label"><input type="checkbox" checked={showDeleted} onChange={e => set({ deleted: e.target.checked ? "1" : null })} />Show deleted</label>
      {active && <Button variant="ghost" onClick={() => { if (timer.current) clearTimeout(timer.current); setSearch(""); set({ q: null, type: null, deleted: null, from: null, to: null, period: null }); }}>Clear</Button>}
    </div>
    <Card>{table}
      <div className="transaction-footer"><span>{entries.length} {entries.length === 1 ? "entry" : "entries"}</span><strong className="number">{flowTotal(totals.incoming, totals.outgoing)}</strong></div>
      <PendingNote count={entries.filter(e => e.pending).length} />
    </Card>
  </div>;
}
/** "+8,050 in · −350 out", dropping a side that is zero so day headers do not read "+3,225 · 0". */
function flowTotal(incoming: number, outgoing: number) {
  const parts = [incoming ? `${formatMoney(incoming, { sign: true })} in` : "", outgoing ? `${formatMoney(-outgoing)} out` : ""].filter(Boolean);
  return parts.join(" · ") || "0";
}

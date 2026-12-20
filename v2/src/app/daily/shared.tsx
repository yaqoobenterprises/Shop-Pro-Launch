import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Clock3 } from "lucide-react";
import type { Book } from "../../engine/book";
import type { Entry } from "../../engine/types";
import { displayDate, validDate } from "../../engine/validation";
import type { Period } from "../../engine/daily-reports";
import { formatMoney } from "../../lib/money";
import { useRoute, useRouter } from "../navigation";
import { describeEntry } from "../describe";
export const money = (p: number) => formatMoney(p, { rs: true });
export const dateLabel = (d: string) => displayDate(d).replace(/^0/, "");
export function HeaderActions({ children }: { children: ReactNode }) {
  const node = document.getElementById("page-actions");
  return node ? createPortal(children, node) : <div className="daily-toolbar">{children}</div>;
}
export function useQuery() {
  const route = useRoute(), router = useRouter(), params = new URLSearchParams(route.search);
  const set = useCallback((values: Record<string, string | null>, replace = false) => {
    const next = new URLSearchParams(router.getSnapshot().search);
    for (const [k, v] of Object.entries(values)) if (v) next.set(k, v); else next.delete(k);
    router.navigate(`${route.path}${next.size ? `?${next}` : ""}`, replace);
  }, [router, route.path]);
  return { params, set };
}
export function queryPeriod(params: URLSearchParams, today: string): Period {
  if (params.get("period") === "all") return { from: "2000-01-01", to: "9999-12-31" };
  const from = params.get("from"), to = params.get("to");
  if (from && to && validDate(from) && validDate(to) && from <= to) return { from, to };
  return { from: `${today.slice(0, 7)}-01`, to: today };
}
export function periodQuery(p: Period) {
  return p.to === "9999-12-31" ? { period: "all", from: null, to: null } : { period: null, from: p.from, to: p.to };
}
export function PendingNote({ count }: { count: number }) { return count ? <p className="meta pending-note">Includes {count} pending {count === 1 ? "entry" : "entries"}</p> : null; }
export function EntryNumber({ entry }: { entry: Entry }) { return entry.pending ? <span className="pending-number" role="img" aria-label="Waiting to sync"><Clock3 aria-hidden="true" /></span> : <>#{entry.no}</>; }
export function useChanged(entries: Entry[]) {
  const previous = useRef(new Map(entries.map(e => [e.id, e.updated_at]))), [changed, setChanged] = useState<Set<string>>(new Set());
  useEffect(() => {
    const next = new Set(entries.filter(e => !previous.current.has(e.id) || previous.current.get(e.id) !== e.updated_at).map(e => e.id));
    previous.current = new Map(entries.map(e => [e.id, e.updated_at]));
    if (!next.size) return;
    setChanged(next); const timer = setTimeout(() => setChanged(new Set()), 1000);
    return () => clearTimeout(timer);
  }, [entries]);
  return changed;
}
export function EntryList({ book, entries, onEdit }: { book: Book; entries: Entry[]; onEdit: (id: string) => void }) {
  const changed = useChanged(entries);
  return <div className="entry-list">{entries.map(e => {
    const d = describeEntry(book, e);
    return <button type="button" key={e.id} className={`entry-row ${changed.has(e.id) ? "entry-arrived" : ""}`} onClick={() => onEdit(e.id)}>
      <span className="entry-number"><EntryNumber entry={e} /></span><span className="entry-copy"><strong>{d.title}</strong><span className="meta">{dateLabel(e.date)} · {d.who || d.sub}</span></span>
      <span className="number">{formatMoney(d.flow === "out" ? -d.amount : d.amount, { sign: d.flow !== "none" })}</span>
    </button>;
  })}</div>;
}

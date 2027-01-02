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
  const route = useRoute(),
    router = useRouter(),
    params = new URLSearchParams(route.search);
  const set = useCallback(
    (values: Record<string, string | null>, replace = false) => {
      const next = new URLSearchParams(router.getSnapshot().search);
      for (const [k, v] of Object.entries(values))
        if (v) next.set(k, v);
        else next.delete(k);
      router.navigate(`${route.path}${next.size ? `?${next}` : ""}`, replace);
    },
    [router, route.path],
  );
  return { params, set };
}
export function queryPeriod(params: URLSearchParams, today: string): Period {
  if (params.get("period") === "all") return { from: "2000-01-01", to: "9999-12-31" };
  const from = params.get("from"),
    to = params.get("to");
  if (from && to && validDate(from) && validDate(to) && from <= to) return { from, to };
  return { from: `${today.slice(0, 7)}-01`, to: today };
}
export function periodQuery(p: Period) {
  return p.to === "9999-12-31"
    ? { period: "all", from: null, to: null }
    : { period: null, from: p.from, to: p.to };
}
/** Keeps an open form on "today" when the day changes under it. Pass on = false for an entry being edited. */
export function useFollowToday(today: string, date: string, setDate: (date: string) => void, on = true) {
  const shown = useRef(today);
  useEffect(() => {
    const before = shown.current;
    shown.current = today;
    if (on && before !== today && date === before) setDate(today);
  }, [today, date, setDate, on]);
}
export function PendingNote({ count }: { count: number }) {
  return count ? (
    <p className="meta pending-note">
      Includes {count} pending {count === 1 ? "entry" : "entries"}
    </p>
  ) : null;
}
export function EntryNumber({ entry }: { entry: Entry }) {
  return entry.pending ? (
    <span className="pending-number" role="img" aria-label="Waiting to sync">
      <Clock3 aria-hidden="true" />
    </span>
  ) : (
    <>#{entry.no}</>
  );
}
export function useChanged(entries: Entry[]) {
  const previous = useRef(new Map(entries.map(e => [e.id, e.updated_at]))),
    [changed, setChanged] = useState<Set<string>>(new Set());
  useEffect(() => {
    const next = new Set(
      entries
        .filter(e => !previous.current.has(e.id) || previous.current.get(e.id) !== e.updated_at)
        .map(e => e.id),
    );
    previous.current = new Map(entries.map(e => [e.id, e.updated_at]));
    if (!next.size) return;
    setChanged(next);
    const timer = setTimeout(() => setChanged(new Set()), 1000);
    return () => clearTimeout(timer);
  }, [entries]);
  return changed;
}
export function EntryList({
  book,
  entries,
  onEdit,
  compact,
}: {
  book: Book;
  entries: Entry[];
  onEdit: (id: string) => void;
  compact?: boolean;
}) {
  const changed = useChanged(entries);
  return (
    <div className="entry-list">
      {entries.map(e => {
        const d = describeEntry(book, e);
        return (
          <button
            type="button"
            key={e.id}
            className={`entry-row ${changed.has(e.id) ? "entry-arrived" : ""}`}
            onClick={() => onEdit(e.id)}
          >
            <span className="entry-number">
              <EntryNumber entry={e} />
            </span>
            <span className="entry-copy">
              <strong>{d.title}</strong>
              <span className="meta">
                {compact
                  ? [entryTime(e), d.who || (e.memo !== d.title ? e.memo : "")].filter(Boolean).join(" · ") ||
                    kindLabelOf(d.sub)
                  : `${dateLabel(e.date)} · ${d.who || d.sub}`}
              </span>
            </span>
            <span className="number">
              {formatMoney(d.flow === "out" ? -d.amount : d.amount, { sign: d.flow !== "none" })}
            </span>
          </button>
        );
      })}
    </div>
  );
}
const timeFormat = new Intl.DateTimeFormat("en-PK", {
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Asia/Karachi",
});
const dayFormat = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "Asia/Karachi",
});
/** When the entry was recorded ("3:45 pm"), only if it was recorded on its own date; back-dated
    and imported entries show no time, because the clock time would not be the time of the sale. */
export function entryTime(entry: Entry): string {
  const at = Date.parse(entry.created_at);
  if (!Number.isFinite(at) || dayFormat.format(at) !== entry.date) return "";
  return timeFormat.format(at).replace(/\s?([AP])M$/i, (_, m: string) => ` ${m.toLowerCase()}m`);
}

/** The first part of a description's sub line: the kind ("Sale"). */
function kindLabelOf(sub: string) {
  return sub.split(" · ")[0] ?? "";
}

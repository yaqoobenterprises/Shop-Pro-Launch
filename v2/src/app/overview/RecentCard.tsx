import { useMemo } from "react";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Clock, HandCoins, Receipt } from "lucide-react";
import { useNotSavedYet } from "../../data/hooks";
import type { Book } from "../../engine/book";
import { compare } from "../../engine/indexes";
import type { Entry } from "../../engine/types";
import { object } from "../../engine/validation";
import { formatMoney } from "../../lib/money";
import { entryTime } from "../daily/shared";
import { describeEntry, kindLabels } from "../describe";
import { Link } from "../navigation";
import { PersonAvatar } from "../PersonAvatar";
import { dayMonth } from "./common";

const glyphs = {
  sale: ArrowDownLeft,
  receive: HandCoins,
  owner_in: ArrowDownLeft,
  loan_in: ArrowDownLeft,
  transfer: ArrowLeftRight,
} as Partial<Record<Entry["kind"], typeof Receipt>>;

/** The last seven entries. */
export function RecentCard({ book, onOpen }: { book: Book; onOpen: (id: string) => void }) {
  const entries = useMemo(
    () =>
      [...book.entries.values()]
        .filter(e => !e.deleted_at && e.kind !== "close")
        .sort(compare)
        .reverse()
        .slice(0, 7),
    [book],
  );
  const yesterday = new Date(Date.parse(`${book.today}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);
  const notSaved = useNotSavedYet();
  const people = entries.some(e => e.person_ids.length > 0);
  return (
    <section
      className="card ov-card reveal"
      style={{ animationDelay: "220ms" }}
      aria-labelledby="recent-title"
    >
      <div className="card-head">
        <h2 className="card-title" id="recent-title">
          Recent transactions
        </h2>
        <Link className="card-link" href="/transactions">
          View all
        </Link>
      </div>
      {entries.length ? (
        <div className={`tx-list${people ? "" : " no-people"}`} role="list">
          {entries.map(e => {
            const d = describeEntry(book, e),
              i = object(e.input),
              person = e.person_ids[0] ? book.people.get(e.person_ids[0]) : undefined;
            const from = book.accounts.get(String(i.money_account_id ?? i.from_account_id ?? "")),
              to = book.accounts.get(String(i.to_account_id ?? ""));
            const via =
              e.kind === "transfer"
                ? `${from?.name ?? ""} → ${to?.name ?? ""}`
                : (from?.name ?? (person ? "On credit" : kindLabels[e.kind]));
            const note = e.memo && e.memo !== d.title && e.memo !== kindLabels[e.kind] ? e.memo : "";
            const Icon =
              d.flow === "out"
                ? ArrowUpRight
                : (glyphs[e.kind] ?? (d.flow === "in" ? ArrowDownLeft : Receipt));
            const day =
                e.date === book.today ? "Today" : e.date === yesterday ? "Yesterday" : dayMonth(e.date),
              time = entryTime(e);
            const amount = formatMoney(d.flow === "out" ? -d.amount : d.amount, { sign: d.flow !== "none" });
            return (
              <button
                key={e.id}
                type="button"
                role="listitem"
                className="tx"
                onClick={() => onOpen(e.id)}
                aria-label={`${d.title}, ${amount} rupees, ${day}${time ? ` ${time}` : ""}`}
              >
                <span className={`glyph${d.flow === "in" ? " in" : ""}`} aria-hidden="true">
                  <Icon />
                </span>
                <span className="tx-main">
                  <span className="e-title">{d.title}</span>
                  <span className="e-sub">
                    <span>{via}</span>
                    {note && <span className="note-tag">{note}</span>}
                    <span className="e-no">
                      {e.no ? (
                        `#${e.no}`
                      ) : (
                        <>
                          <Clock aria-hidden="true" />
                          {notSaved.has(e.id) ? <span className="not-saved">Not saved yet</span> : "Pending"}
                        </>
                      )}
                    </span>
                  </span>
                </span>
                <span className={`e-person${person ? "" : " none"}`}>
                  {person && (
                    <>
                      <PersonAvatar person={person} size={24} />
                      <span>{person.name}</span>
                    </>
                  )}
                </span>
                <span className="e-when">
                  <b>{day}</b>
                  {time}
                </span>
                <span className={`e-amt number${d.flow === "in" ? " pos" : d.flow === "none" ? " t" : ""}`}>
                  {amount}
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <p className="tx-empty meta">No transactions yet. Record a sale and it shows here.</p>
      )}
    </section>
  );
}

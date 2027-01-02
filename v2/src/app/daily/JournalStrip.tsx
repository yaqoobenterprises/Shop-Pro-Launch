import { useMemo } from "react";
import * as Popover from "@radix-ui/react-popover";
import { useBook } from "../../data/hooks";
import type { Book } from "../../engine/book";
import { previewDraft } from "../../engine/daily-reports";
import { formatMoney, parseAmount } from "../../lib/money";
import { itemsMode, toDraft, type FormDraft } from "./draft";

/** The journal the entry will post, worked out live. Before an amount is typed the account names
 *  still show (worked out with a 1 paisa stand-in), with dashes instead of figures. */
function useJournal(book: Book, q: FormDraft, editing = false) {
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

import { useMemo } from "react";
import { ArrowDownLeft, ArrowUpRight, Banknote, Landmark } from "lucide-react";
import type { Book } from "../../engine/book";
import { flowTotals } from "../../engine/daily-reports";
import type { Entry } from "../../engine/types";
import { PendingNote, money } from "../daily/shared";
import { openNewEntry } from "../daily/new-entry";
import { Link } from "../navigation";
import { plural, share, type Report } from "./common";

/** Below this, cash at the counter is called low and the card offers to move money from the bank. */
const LOW_CASH = 100000;

/** The balance of cash and each bank, and what came in and went out today. */
export function CashCard({ book, report }: { book: Book; report: Report }) {
  const positive = report.cash.reduce((n, r) => n + Math.max(0, r.balance), 0) || 1;
  const today = useMemo(
    () =>
      [...book.entries.values()].filter(e => !e.deleted_at && e.date === book.today && e.kind !== "close"),
    [book],
  );
  const flows = flowTotals(book, today),
    nets = today
      .map(e =>
        (book.lines.get(e.id) ?? []).some(l => {
          const r = book.accounts.get(l.account_id)?.role;
          return r === "cash" || r === "bank";
        })
          ? e
          : null,
      )
      .filter(Boolean) as Entry[];
  const ins = nets.filter(e => flowTotals(book, [e]).incoming > 0).length,
    outs = nets.filter(e => flowTotals(book, [e]).outgoing > 0).length;
  const cash = report.cash.find(r => r.role === "cash"),
    bank = report.cash.filter(r => r.role === "bank").sort((a, b) => b.balance - a.balance)[0];
  const low = !!cash && cash.balance < LOW_CASH && !!bank && bank.balance > 0;
  return (
    <section className="card ov-card reveal" style={{ animationDelay: "260ms" }} aria-labelledby="cash-title">
      <div className="card-head">
        <h2 className="card-title" id="cash-title">
          {report.cash.length > 1 ? "Cash and bank" : "Money you have"}
        </h2>
        <Link className="card-link" href="/balance">
          Balance sheet
        </Link>
      </div>
      <div className="acct-list">
        {report.cash.map(r => {
          const isBank = r.role === "bank",
            Icon = isBank ? Landmark : Banknote;
          return (
            <Link key={r.account_id} className="acct" href={`/ledger?account=${r.account_id}`}>
              <span className="acct-row">
                <span className={`acct-ic${isBank ? " bank" : ""}`} aria-hidden="true">
                  <Icon />
                </span>
                <span className="acct-copy">
                  <span className="acct-name">{r.name}</span>
                  <span className="acct-sub">{isBank ? "Bank account" : "At the shop counter"}</span>
                </span>
                <span className={`acct-amt number${r.balance < 0 ? " tone-neg" : ""}`}>
                  {money(r.balance)}
                  <small>{Math.round((Math.max(0, r.balance) / positive) * 100)}% of total</small>
                </span>
              </span>
              <span className="acct-bar" aria-hidden="true">
                <i className={isBank ? "bank" : ""} style={share(Math.max(0, r.balance), positive)} />
              </span>
            </Link>
          );
        })}
      </div>
      <div className="today-io">
        <div className="io">
          <div className="io-k">
            <ArrowDownLeft aria-hidden="true" />
            Came in today
          </div>
          <div className="io-v number">{money(flows.incoming)}</div>
          <div className="io-c">{plural(ins, "entry", "entries")}</div>
        </div>
        <div className="io">
          <div className="io-k">
            <ArrowUpRight aria-hidden="true" />
            Went out today
          </div>
          <div className="io-v number">{money(flows.outgoing)}</div>
          <div className="io-c">{plural(outs, "entry", "entries")}</div>
        </div>
      </div>
      {low && (
        <div className="nudge">
          <span className="n-ic" aria-hidden="true">
            <Banknote />
          </span>
          <span>
            <strong>Cash in hand is low</strong>
            <span className="number">{money(cash.balance)} at the counter</span>
          </span>
          <button
            type="button"
            className="button secondary sm"
            onClick={() => openNewEntry({ kind: "transfer", from: bank.account_id, to: cash.account_id })}
          >
            Move from {bank.name}
          </button>
        </div>
      )}
      <div className="foot-row">
        <span>Total</span>
        <strong className="number">{money(report.cashTotal)}</strong>
      </div>
      <PendingNote count={report.balancePending} />
    </section>
  );
}

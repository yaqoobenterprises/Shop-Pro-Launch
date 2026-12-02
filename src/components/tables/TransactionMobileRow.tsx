import { ArrowDownLeft, ArrowUpRight, Ban, ChevronRight } from "lucide-react";
import type { Transaction } from "../../types/ledger";
import { formatPaisa } from "../../lib/money";
import { formatDisplayDate } from "../../lib/dates";

const labels = { income: "Income", expense: "Expense", capital_in: "Capital", withdrawal: "Drawing", adjustment: "Adjustment" };

export function TransactionMobileRow({ transaction: tx, onView }: { transaction: Transaction; onView: (tx: Transaction) => void }) {
  const incoming = tx.type === "income" || tx.type === "capital_in" || (tx.type === "adjustment" && tx.adjustment_dir === "in");
  const voided = tx.status === "voided";
  const Icon = voided ? Ban : incoming ? ArrowDownLeft : ArrowUpRight;
  return <button type="button" className="cashbook-mobile-entry" data-voided={voided} onClick={() => onView(tx)}>
    <span className={`cashbook-mobile-entry__icon ${incoming ? "positive" : "negative"}`}><Icon size={19} aria-hidden="true" /></span>
    <span className="cashbook-mobile-entry__copy"><strong>{tx.raw_text || tx.category_name || labels[tx.type]}</strong><small>{formatDisplayDate(tx.business_date)} · {tx.account_name || "Account"}</small><span className="cashbook-mobile-entry__kind">{voided ? "Voided" : labels[tx.type]}</span></span>
    <strong className={`cashbook-mobile-entry__amount num ${incoming && !voided ? "positive" : ""}`}>{incoming ? "+" : "−"}{formatPaisa(tx.amount_paisa)}</strong>
    <ChevronRight size={15} aria-hidden="true" />
  </button>;
}

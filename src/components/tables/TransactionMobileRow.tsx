import { ENTRY_TYPE_LABELS as labels } from "../../lib/entryLabels";
import { ArrowDownLeft, ArrowUpRight, ArrowLeftRight, Ban, ChevronRight } from "lucide-react";
import type { Transaction } from "../../types/ledger";
import { formatDisplayDate } from "../../lib/dates";
import { receiptAmount, receiptTypeLabel } from "../../lib/receiptPresentation";



export function TransactionMobileRow({ transaction: tx, onView }: { transaction: Transaction; onView: (tx: Transaction) => void }) {
  const incoming = tx.type === "income" || tx.type === "customer_receipt" || tx.type === "loan_borrowed" || tx.type === "capital_in" || (tx.type === "adjustment" && tx.adjustment_dir === "in");
  const voided = tx.status === "voided";
  const outgoing = tx.type === 'expense' || tx.type === 'supplier_payment' || tx.type === 'loan_lent' || tx.type === 'withdrawal' || tx.type === 'adjustment' && tx.adjustment_dir === 'out';
  const Icon = voided ? Ban : incoming ? ArrowDownLeft : outgoing ? ArrowUpRight : ArrowLeftRight;
  const amount = `${incoming ? '+' : ''}${receiptAmount(tx)}`;
  return <button type="button" className="cashbook-mobile-entry" data-voided={voided} data-long-amount={amount.length > 18} data-direction={incoming ? 'in' : outgoing ? 'out' : 'unknown'} onClick={() => onView(tx)}>
    <span className={`cashbook-mobile-entry__icon ${incoming ? "positive" : outgoing ? "negative" : ""}`}><Icon size={19} aria-hidden="true" /></span>
    <span className="cashbook-mobile-entry__copy"><strong>{tx.raw_text || tx.category_name || labels[tx.type]}</strong><small>{formatDisplayDate(tx.business_date)} · {tx.account_name || "Account name unavailable"}</small><span className="cashbook-mobile-entry__kind">{voided ? `Voided · ${receiptTypeLabel(tx)}` : receiptTypeLabel(tx)}</span></span>
    <strong className={`cashbook-mobile-entry__amount num ${incoming && !voided ? "positive" : ""}`}>{amount}</strong>
    <ChevronRight size={15} aria-hidden="true" />
  </button>;
}

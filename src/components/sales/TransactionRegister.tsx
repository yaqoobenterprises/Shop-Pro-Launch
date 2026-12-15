import { useLayoutEffect, useRef, type ReactNode } from "react";
import { ArrowDownLeft, ArrowUpRight, ArrowLeftRight, CirclePlus, Ban, ChevronRight, ChevronLeft, Rows3 } from "lucide-react";
import type { Transaction } from "../../types/ledger";
import { formatDisplayDate, formatKarachiTime } from "../../lib/dates";
import { receiptAmount, receiptTypeLabel } from "../../lib/receiptPresentation";
import { formatPaisa } from "../../lib/money";
import { Skeleton } from "../ui/skeleton";

const icons = { income: ArrowDownLeft, expense: ArrowUpRight, capital_in: CirclePlus,
  withdrawal: ArrowUpRight, adjustment: ArrowLeftRight } as const;

function TransactionRow({ tx, onView }: { tx: Transaction; onView: (transaction: Transaction) => void }) {
  const title = tx.note?.trim() || tx.raw_text?.trim() || tx.category_name || receiptTypeLabel(tx);
  const category = tx.category_name?.trim();
  const incoming = tx.type === "income" || tx.type === "capital_in" || (tx.type === "adjustment" && tx.adjustment_dir === "in");
  const outgoing = tx.type === "expense" || tx.type === "withdrawal" || (tx.type === "adjustment" && tx.adjustment_dir === "out");
  const voided = tx.status === "voided";
  const Icon = voided ? Ban : icons[tx.type] || ArrowLeftRight;
  const amount = `${incoming ? "+" : ""}${receiptAmount(tx)}`;
  return <li>
    <button type="button" className="transaction-register-row" data-voided={voided} disabled={Boolean(tx.posting_state)}
      data-direction={incoming ? "in" : outgoing ? "out" : "unknown"}
      aria-label={`View receipt for ${title}, ${formatPaisa(tx.amount_paisa)}, ${receiptTypeLabel(tx)}, ${formatDisplayDate(tx.business_date)}${voided ? ", Voided" : ""}`}
      onClick={event => { event.currentTarget.focus(); onView(tx); }}>
      <span className="transaction-register-date">
        {formatDisplayDate(tx.business_date)}
        {tx.created_at && <small>{formatKarachiTime(tx.created_at)}</small>}
      </span>
      <span className="transaction-register-entry">
        <span className="transaction-register-icon" data-kind={tx.type}><Icon size={18} aria-hidden="true" /></span>
        <span className="transaction-register-description">
          <strong>{title}</strong>
          {category && category !== title && <small>{category}</small>}
          <small className="transaction-mobile-time">{formatDisplayDate(tx.business_date)}{tx.created_at ? " · " + formatKarachiTime(tx.created_at) : ""}</small>
          <small className="transaction-mobile-type">{receiptTypeLabel(tx)}</small>
          {tx.posting_state && <small>{tx.posting_state === "failed" ? "Sync needs attention" : "Pending on this device"}</small>}
          {voided && <small className="transaction-register-voided">Voided</small>}
        </span>
      </span>
      <span className="transaction-register-type">{receiptTypeLabel(tx)}</span>
      <strong className="transaction-register-amount num">{amount}</strong>
      <ChevronRight className="transaction-register-arrow" size={16} aria-hidden="true" />
    </button>
  </li>;
}

export function TransactionRegister({ transactions, total, page, pageSize, loading, error, onView, onRetry, onPageChange, toolbar }: {
  transactions: Transaction[]; total: number; page: number; pageSize: number; loading: boolean; error: string;
  onView: (transaction: Transaction) => void; onRetry: () => void; onPageChange: (page: number) => void; toolbar?: ReactNode;
}) {
  const scroll = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (scroll.current) scroll.current.scrollTop = 0; }, [page, loading]);
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const countText = total === 1 ? "1 transaction" : `${total.toLocaleString()} transactions`;
  return <section className="transaction-register" aria-label="Transactions" aria-busy={loading || undefined}>
    <div className="transactions-toolbar" role="group" aria-label="Search and filter transactions">
    {toolbar}
    <div className="transaction-register-head"><span>{loading ? "Loading transactions…" : error ? "Records unavailable" : countText}</span></div>
    </div>
    {!loading && !error && total > 0 && <div className="transaction-columns" aria-hidden="true">
      <span>Date</span><span>Description</span><span>Type</span><span>Amount</span>
    </div>}
    <div ref={scroll} className="transaction-register-scroll" role="region" aria-label="Transaction list" tabIndex={0}>
    {loading ? <div className="transaction-register-loading" aria-hidden="true">{Array.from({length: 5}, (_, i) => <Skeleton key={i} className="h-14 w-full" />)}</div>
      : error || total === 0 ? <div className="empty-state" role={error ? "alert" : "status"}>
        <Rows3 size={26} aria-hidden="true" /><strong>{error ? "Records unavailable" : "No matching transactions"}</strong>
        <p>{error || "Try a different search or filter."}</p>
        {error && <button type="button" className="button button-secondary" onClick={onRetry}>Retry</button>}
      </div> : <ul className="transaction-register-list" aria-label="Transaction records">
        {transactions.map(tx => <TransactionRow key={tx.id} tx={tx} onView={onView} />)}
      </ul>}
    </div>
    <nav className="table-footer transaction-register-footer" aria-label="Transactions pagination" data-single={pageCount === 1}>
      <span>{loading ? "Loading records…" : error ? "Count unavailable" : total ? `${page * pageSize + 1}–${Math.min((page + 1) * pageSize, total)} of ${total.toLocaleString()}` : "0 records"}</span>
      <div>
        <button type="button" aria-label="Previous transaction page" disabled={loading || Boolean(error) || page === 0} onClick={() => onPageChange(page - 1)}><ChevronLeft size={17} aria-hidden="true" /></button>
        <span aria-live="polite">{loading ? "Loading…" : error ? "Page unavailable" : `Page ${page + 1} of ${pageCount}`}</span>
        <button type="button" aria-label="Next transaction page" disabled={loading || Boolean(error) || page >= pageCount - 1} onClick={() => onPageChange(page + 1)}><ChevronRight size={17} aria-hidden="true" /></button>
      </div>
    </nav>
  </section>;
}

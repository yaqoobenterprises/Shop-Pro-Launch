import { useLayoutEffect, useRef, type ReactNode } from "react";
import { ArrowDownLeft, ArrowUpRight, ArrowLeftRight, CirclePlus, Ban, ChevronRight, ChevronLeft, Rows3 } from "lucide-react";
import type { Transaction } from "../../types/ledger";
import { formatDisplayDate, formatKarachiTime } from "../../lib/dates";
import { receiptAmount, receiptTypeLabel } from "../../lib/receiptPresentation";
import { formatPaisa } from "../../lib/money";
import { Skeleton } from "../ui/skeleton";
import { WorkspaceToolbar } from "../layout/WorkspaceChrome";

const icons = { income: ArrowDownLeft, expense: ArrowUpRight, capital_in: CirclePlus,
  withdrawal: ArrowUpRight, adjustment: ArrowLeftRight, customer_receipt: ArrowDownLeft, supplier_payment: ArrowUpRight, loan_lent: ArrowUpRight, loan_borrowed: ArrowDownLeft,asset_purchase:ArrowUpRight } as const;

function TransactionRow({ tx, showDate, onView }: { tx: Transaction; showDate: boolean; onView: (transaction: Transaction) => void }) {
  const title = tx.note?.trim() || tx.raw_text?.trim() || tx.category_name || receiptTypeLabel(tx);
  const category = tx.category_name?.trim();
  const recordedAt = tx.created_at || tx.device_entry_time;
  const incoming = tx.type === "income" || tx.type === "customer_receipt" || tx.type === "loan_borrowed" || tx.type === "capital_in" || (tx.type === "adjustment" && tx.adjustment_dir === "in");
  const outgoing = tx.type === "expense" || tx.type === 'supplier_payment' || tx.type === 'loan_lent' || tx.type === "withdrawal" ||
    (tx.type === "asset_purchase" && tx.source_kind!=="credit_bill") || (tx.type === "adjustment" && tx.adjustment_dir === "out");
  const voided = tx.status === "voided";
  const Icon = voided ? Ban : icons[tx.type] || ArrowLeftRight;
  const amount = `${incoming ? "+" : ""}${receiptAmount(tx)}`;
  return <li>
    {showDate && <h3 className="transaction-day">{formatDisplayDate(tx.business_date)}</h3>}
    <button type="button" className="transaction-register-row" data-voided={voided} disabled={Boolean(tx.posting_state)}
      data-long-amount={amount.length > 17}
      data-direction={incoming ? "in" : outgoing ? "out" : "unknown"}
      aria-label={`View receipt for ${title}, ${formatPaisa(tx.amount_paisa)}, ${receiptTypeLabel(tx)}, ${formatDisplayDate(tx.business_date)}${voided ? ", Voided" : ""}`}
      onClick={event => { event.currentTarget.focus(); onView(tx); }}>
      <span className="transaction-register-date">
        {formatDisplayDate(tx.business_date)}
        {recordedAt && <small>{formatKarachiTime(recordedAt)}</small>}
      </span>
      <span className="transaction-register-entry">
        <span className="transaction-register-icon" data-kind={tx.type}><Icon size={18} aria-hidden="true" /></span>
        <span className="transaction-register-description">
          <strong>{title}</strong>
          {category && category !== title && <small className="transaction-desktop-category">{category}</small>}
          <small className="transaction-mobile-meta">
            {category && category !== title && <span>{category}</span>}
            {recordedAt && <time dateTime={recordedAt}>{formatKarachiTime(recordedAt)}</time>}
          </small>
          {tx.posting_state && <small className="transaction-row-status">{tx.posting_state === "failed" ? "Sync needs attention" : "Pending on this device"}</small>}
          {voided && <small className="transaction-row-status">Voided</small>}
        </span>
      </span>
      <span className="transaction-register-type" data-important={tx.type !== 'income' && tx.type !== 'expense'}>{receiptTypeLabel(tx)}</span>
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
  const previousPage = useRef(page);
  const requestedPage = useRef(false);
  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0;
    if (previousPage.current !== page && requestedPage.current) {
      scroll.current?.closest('section')?.scrollIntoView?.({ block: 'start' });
      scroll.current?.focus({ preventScroll: true });
    }
    requestedPage.current = false;
    previousPage.current = page;
  }, [page]);
  const changePage = (next: number) => { requestedPage.current = true; onPageChange(next); };
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const countText = total === 1 ? "1 transaction" : `${total.toLocaleString()} transactions`;
  return <section className="transaction-register" aria-label="Transactions" aria-busy={loading || undefined}>
    <WorkspaceToolbar className="transactions-page"><div className="transactions-toolbar" role="group" aria-label="Search and filter transactions">
    {toolbar}
    <div className="transaction-register-head"><span>{loading || error ? "—" : countText}</span></div>
    </div></WorkspaceToolbar>
    {!loading && !error && total > 0 && <div className="transaction-columns" aria-hidden="true">
      <span>Date</span><span>Description</span><span>Type</span><span>Amount</span>
    </div>}
    <div ref={scroll} className="transaction-register-scroll" role="region" aria-label="Transaction list" tabIndex={0}>
    {loading ? <div className="transaction-register-loading" aria-hidden="true">{Array.from({length: 5}, (_, i) => <Skeleton key={i} className="h-14 w-full" />)}</div>
      : error || total === 0 ? <div className="empty-state" role={error ? "alert" : "status"}>
        {!error && <Rows3 size={26} aria-hidden="true" />}<strong>{error ? "—" : "No matching transactions"}</strong>
        {!error && <p>Try a different search or filter.</p>}
        {error && <button type="button" aria-label="Retry transactions" className="button button-secondary" onClick={onRetry}>Retry</button>}
      </div> : <ul className="transaction-register-list" aria-label="Transaction records">
        {transactions.map((tx, index) => <TransactionRow key={tx.id} tx={tx}
          showDate={index === 0 || tx.business_date !== transactions[index - 1].business_date} onView={onView} />)}
      </ul>}
    </div>
    <nav className="table-footer transaction-register-footer" aria-label="Transactions pagination" data-single={pageCount === 1}>
      <span>{loading || error ? "—" : total ? `${page * pageSize + 1}–${Math.min((page + 1) * pageSize, total)} of ${total.toLocaleString()}` : "0 records"}</span>
      <div>
        <button type="button" aria-label="Previous transaction page" disabled={loading || Boolean(error) || page === 0} onClick={() => changePage(page - 1)}><ChevronLeft size={17} aria-hidden="true" /></button>
        <span aria-live="polite"><span className="transaction-page-full">{loading || error ? "—" : `Page ${page + 1} of ${pageCount}`}</span>
          <span className="transaction-page-compact" aria-hidden="true">{loading ? "…" : error ? "—" : `${page + 1} / ${pageCount}`}</span></span>
        <button type="button" aria-label="Next transaction page" disabled={loading || Boolean(error) || page >= pageCount - 1} onClick={() => changePage(page + 1)}><ChevronRight size={17} aria-hidden="true" /></button>
      </div>
    </nav>
  </section>;
}

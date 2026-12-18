import { LoadingShape } from "../common/LoadingShape";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDownLeft, ArrowUpRight, ArrowLeftRight, CirclePlus, ChevronLeft, ChevronRight } from "lucide-react";
import { formatKarachiTime } from "../../lib/dates";
import { ENTRY_TYPE_LABELS } from "../../lib/entryLabels";
import { formatPaisa } from "../../lib/money";
import type { LedgerAccount, Transaction, TransactionDraft } from "../../types/ledger";

const description = (entry: Transaction | TransactionDraft) =>
  entry.note?.trim() || entry.category_name || ENTRY_TYPE_LABELS[entry.type] || "Investment (legacy)";

const activityTitle = (entry: Transaction) => entry.source_kind && entry.source_kind !== 'cashbook' ? entry.raw_text || description(entry) : entry.category_name?.trim() || description(entry);
const activityIcons = {
  income: ArrowDownLeft, expense: ArrowUpRight, capital_in: CirclePlus,
  withdrawal: ArrowUpRight, adjustment: ArrowLeftRight, customer_receipt: ArrowDownLeft, supplier_payment: ArrowUpRight, loan_lent: ArrowUpRight, loan_borrowed: ArrowDownLeft,
} as const;

function PendingEntry({ draft, accounts, busy, onPost }: {
  draft: TransactionDraft; accounts: LedgerAccount[]; busy: boolean;
  onPost: (draftId: string, accountId: string) => void;
}) {
  const [choice, setChoice] = useState("");
  const account = draft.pending_account_id || choice;
  return <li className="cashbook-record cashbook-record--draft">
    <span><strong>{description(draft)}</strong><small>{draft.pending_account_id ? "Pending" : "Draft"}{draft.business_date && ` · ${draft.business_date}`}</small></span>
    <strong className="cashbook-record-amount">{formatPaisa(draft.amount_paisa)}</strong>
    <div className="cashbook-pending-action">
      {draft.pending_account_id ? <small>{accounts.find(item => item.id === account)?.name || "Original account"}</small> :
        <select aria-label={`Account for ${description(draft)}`} value={choice} onChange={event => setChoice(event.target.value)}>
          <option value="">Choose account</option>
          {accounts.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>}
      <button className="button button-secondary" disabled={!account || busy} onClick={() => onPost(draft.id, account)}>
        {draft.pending_account_id ? "Retry" : "Post draft"}
      </button>
    </div>
  </li>;
}

// Draft controls occupy their own page so they never squeeze posted records.
type ActivityPage = { drafts: TransactionDraft[]; entries: Transaction[] };
function activityPages(transactions: Transaction[], drafts: TransactionDraft[], size: number): ActivityPage[] {
  const pages: ActivityPage[] = drafts.map(draft => ({ drafts: [draft], entries: [] }));
  const entries = [...transactions].reverse();
  for (let offset = 0; offset < entries.length; offset += size) {
    pages.push({ drafts: [], entries: entries.slice(offset, offset + size) });
  }
  return pages.length ? pages : [{ drafts: [], entries: [] }];
}

export function CashbookRegister({ transactions, drafts, accounts, busy, loading, error, onPost, onRetry, onEntries, onView, inventoryActivity }: {
  transactions: Transaction[]; drafts: TransactionDraft[]; accounts: LedgerAccount[];
  busy: boolean; loading: boolean; error: string | null;
  onPost: (draftId: string, accountId: string) => void; onRetry: () => void; onEntries: () => void; onView?: (entry: Transaction) => void;
  inventoryActivity?: ReactNode;
}) {
  const body = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(6);
  const [page, setPage] = useState(0);
  const [showInventory, setShowInventory] = useState(false);

  useEffect(() => {
    const element = body.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const fitted = getComputedStyle(element).contain?.includes("size");
      const rowHeight = parseFloat(getComputedStyle(element).getPropertyValue("--cashbook-row-height")) || 64;
      setSize(fitted ? Math.max(1, Math.floor(element.clientHeight / rowHeight)) : 6);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, []);
  const pages = activityPages(transactions, drafts, size);
  const current = Math.min(page, pages.length - 1);
  const visible = pages[current];
  const inventoryOpen = showInventory && Boolean(inventoryActivity);
  return <section className="cashbook-register" aria-labelledby="cashbook-activity">
    <div className="cashbook-section-head">
      <h2 id="cashbook-activity">Activity</h2>
      <div className="cashbook-activity-actions">
        {inventoryActivity && <button type="button" className="cashbook-link" aria-pressed={inventoryOpen} onClick={() => setShowInventory(value => !value)}>{inventoryOpen ? "Cash Book" : "Inventory payments"}</button>}
        <button type="button" className="cashbook-link" onClick={onEntries}>All transactions</button>
      </div>
    </div>
    {!inventoryOpen && error && <div className="cashbook-inline-error"><span aria-label="Activity unavailable">—</span><button type="button" aria-label="Retry activity" onClick={onRetry}>Retry</button></div>}
    {!inventoryOpen && loading && (transactions.length > 0 || drafts.length > 0) && <span className="sr-only" role="status">Updating entries…</span>}
    <div className="cashbook-activity-body" ref={body}>
      {inventoryOpen ? inventoryActivity : <>
        {loading && !transactions.length && !drafts.length && <LoadingShape kind="rows" label="Loading entries…" />}
        {!loading && !error && !transactions.length && !drafts.length && <p className="cashbook-muted">No entries on this date.</p>}
        {visible.drafts.length > 0 && <ul className="cashbook-records" aria-label="Pending entries">
          {visible.drafts.map(draft => <PendingEntry key={draft.id} draft={draft} accounts={accounts} busy={busy} onPost={onPost} />)}
        </ul>}
        {visible.entries.length > 0 && <ul className="cashbook-records" aria-label="Cash Book entries">
          {visible.entries.map(entry => {
            const outflow = entry.type === "expense" || entry.type === 'supplier_payment' || entry.type === 'loan_lent' ||
              entry.type === "withdrawal" || (entry.type==="asset_purchase" && entry.source_kind!=="credit_bill") || entry.adjustment_dir === "out";
            const noncashAsset = entry.type==="asset_purchase" && entry.source_kind==="credit_bill";
            const Icon = activityIcons[entry.type] || ArrowLeftRight;
            const title = activityTitle(entry);
            const accountName = entry.account_name || accounts.find(item => item.id === entry.account_id)?.name;
            const time = entry.created_at ? formatKarachiTime(entry.created_at) : "";
            const detail = [accountName, time].filter(Boolean).join(" · ") || ENTRY_TYPE_LABELS[entry.type];
            const Row = onView ? "button" : "div";
            return <li key={entry.id}><Row {...(onView ? { type: "button" as const, onClick: () => onView(entry), "aria-label": `View receipt for ${title}` } : {})} className="cashbook-record cashbook-record--posted" data-voided={entry.status === "voided"}>
              <span className="cashbook-record-icon" data-kind={entry.type} role="img" aria-label={ENTRY_TYPE_LABELS[entry.type] || "Investment (legacy)"}><Icon size={19} aria-hidden="true" /></span>
              <span><strong>{title}</strong><small>{detail}</small>{entry.status === "voided" && <small>Voided</small>}</span>
              <strong className="cashbook-record-amount" data-outflow={outflow} data-noncash={noncashAsset}>{noncashAsset ? "" : outflow ? "−" : "+"}{formatPaisa(entry.amount_paisa)}</strong>
            </Row></li>;
          })}
        </ul>}
      </>}
    </div>
    {!inventoryOpen && <nav className="cashbook-pagination" aria-label="Activity pages">
      <span aria-live="polite">{transactions.length + drafts.length} entries</span>
      <div>
        <button type="button" aria-label="Previous activity page" disabled={current === 0} onClick={() => setPage(current - 1)}><ChevronLeft size={18} aria-hidden="true" /></button>
        <span aria-live="polite">{current + 1} / {pages.length}</span>
        <button type="button" aria-label="Next activity page" disabled={current >= pages.length - 1} onClick={() => setPage(current + 1)}><ChevronRight size={18} aria-hidden="true" /></button>
      </div>
    </nav>}
  </section>;
}

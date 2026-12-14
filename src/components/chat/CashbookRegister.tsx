import { useState } from "react";
import { ENTRY_TYPE_LABELS } from "../../lib/entryLabels";
import { formatPaisa } from "../../lib/money";
import type { LedgerAccount, Transaction, TransactionDraft } from "../../types/ledger";

const description = (entry: Transaction | TransactionDraft) =>
  entry.note?.trim() || entry.category_name || ENTRY_TYPE_LABELS[entry.type];

function PendingEntry({ draft, accounts, busy, onPost }: {
  draft: TransactionDraft; accounts: LedgerAccount[]; busy: boolean;
  onPost: (draftId: string, accountId: string) => void;
}) {
  const [choice, setChoice] = useState("");
  const account = draft.pending_account_id || choice;
  return <li className="cashbook-record">
    <span><strong>{description(draft)}</strong><small>{draft.pending_account_id ? "Pending" : "Draft"}</small></span>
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

export function CashbookRegister({ transactions, drafts, accounts, busy, loading, error, onPost, onRetry, onEntries }: {
  transactions: Transaction[]; drafts: TransactionDraft[]; accounts: LedgerAccount[];
  busy: boolean; loading: boolean; error: string | null;
  onPost: (draftId: string, accountId: string) => void; onRetry: () => void; onEntries: () => void;
}) {
  return <section className="cashbook-register" aria-labelledby="cashbook-activity">
    <div className="cashbook-section-head">
      <h2 id="cashbook-activity">Activity</h2>
      <button type="button" className="cashbook-link" onClick={onEntries}>All entries</button>
    </div>
    {error && <div className="cashbook-inline-error" role="alert"><span>{transactions.length || drafts.length ? "Showing last loaded entries." : "Activity could not load."}</span><button type="button" onClick={onRetry}>Retry activity</button></div>}
    {loading && <p className="cashbook-muted" role="status">Loading entries…</p>}
    {!loading && !error && !transactions.length && !drafts.length && <p className="cashbook-muted">No entries on this date.</p>}
    {drafts.length > 0 && <ul className="cashbook-records" aria-label="Pending entries">
      {drafts.map(draft => <PendingEntry key={draft.id} draft={draft} accounts={accounts} busy={busy} onPost={onPost} />)}
    </ul>}
    {transactions.length > 0 && <ul className="cashbook-records" aria-label="Cash Book entries">
      {[...transactions].reverse().map(entry => {
        const outflow = entry.type === "expense" || entry.type === "withdrawal" || entry.adjustment_dir === "out";
        return <li className="cashbook-record" key={entry.id} data-voided={entry.status === "voided"}>
          <span><strong>{description(entry)}</strong><small>{ENTRY_TYPE_LABELS[entry.type]}{entry.account_name && ` · ${entry.account_name}`}{entry.status === "voided" && " · Voided"}</small></span>
          <strong className="cashbook-record-amount" data-outflow={outflow}>{outflow ? "−" : "+"}{formatPaisa(entry.amount_paisa)}</strong>
        </li>;
      })}
    </ul>}
  </section>;
}

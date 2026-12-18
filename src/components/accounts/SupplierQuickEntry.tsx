import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "../../context/AuthContext";
import { useBusinessDate } from "../../hooks/useBusinessDate";
import { useSubmissionGuard } from "../../hooks/useSubmissionGuard";
import { parseInputToPaisa } from "../../lib/money";
import { ledgerService } from "../../services/ledgerService";
import { CustomerCreditError, formatCreditAmount } from "../../services/customerCreditService";
import { readSuppliers, postSupplierCredit, type SupplierBalance, type SupplierPostingAction } from "../../services/partyBalanceService";
import type { LedgerAccount } from "../../types/ledger";
import { Modal } from "../common/Modal";
import { Input } from "../common/Input";
import { Select } from "../common/Select";
import { Button } from "../common/Button";
import "../credit/customer-credit.css";

type Attempt = { operation: string; action: SupplierPostingAction; input: Record<string,string> };
export function SupplierQuickEntry({ onClose, onPosted, supplier: initial, initialAction = "BILL", entryId }: {
  onClose: () => void; onPosted: () => void; supplier?: SupplierBalance;
  initialAction?: SupplierPostingAction; entryId?: string;
}) {
  const { user, organization, isDemoMode } = useAuth();
  if (!user || isDemoMode || !["OWNER","MANAGER"].includes(user.role)) return null;
  return <SupplierEntryForm key={user.id + ":" + organization.id} storageKey={`shop-pro:supplier-credit:${organization.id}:${user.id}`}
    onClose={onClose} onPosted={onPosted} initial={initial} initialAction={initialAction} entryId={entryId} />;
}
function SupplierEntryForm({ storageKey, onClose, onPosted, initial, initialAction, entryId }: {
  storageKey: string; onClose: () => void; onPosted: () => void; initial?: SupplierBalance;
  initialAction: SupplierPostingAction; entryId?: string;
}) {
  const today = useBusinessDate();
  const [action, setAction] = useState(initialAction);
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  const [rows, setRows] = useState<SupplierBalance[]>([]);
  const [supplierId, setSupplierId] = useState(initial?.id || "");
  const [accounts, setAccounts] = useState<LedgerAccount[]>([]);
  const [accountId, setAccountId] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [pending, setPending] = useState<Attempt | null>(() => {
    try { return JSON.parse(sessionStorage.getItem(storageKey) || "null") as Attempt | null; }
    catch { return null; }
  });
  const { busy, run } = useSubmissionGuard();
  useEffect(() => {
    let active = true;
    Promise.all([initial ? Promise.resolve({ rows: [initial], hasMore: false }) : readSuppliers(term),
      ledgerService.getPaymentAccounts({ requireCloudSource: true })]).then(([list, items]) => {
      if (!active) return;
      setRows(list.rows.filter(item => item.active)); setMore(list.hasMore);
      const available = items.filter(item => item.is_active);
      setAccounts(available); setAccountId(previous => available.some(item => item.id === previous) ? previous : available.find(item => item.is_default)?.id || available[0]?.id || "");
      setLoadError(""); setLoading(false);
    }).catch(() => { if (active) { setLoadError("Accounts could not load. Close and reopen to retry."); setLoading(false); } });
    return () => { active = false; };
  }, [initial, term]);
  const supplier = rows.find(item => item.id === supplierId);
  const cancelling = action === "VOID_DOCUMENT" || action === "VOID_PAYMENT";
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      setError("");
      const parsed = parseInputToPaisa(amount);
      if (!pending && (!supplier || (cancelling ? !entryId || note.trim().length < 3 : !parsed.isValid || parsed.paisa <= 0 || parsed.paisa > 99_999_999_999_999 || !date || date > today || (action !== "BILL" && !accounts.some(item => item.id === accountId))))) {
        setError("Choose a valid account and enter valid details."); return;
      }
      const input: Record<string,string> = cancelling ? { supplierId, entryId: entryId || "", reason: note.trim() } : {
        supplierId, amountMinor: String(parsed.paisa), date, note, ...(action === "BILL" ? { classification: "OPERATING_EXPENSE" } : { accountId }),
      };
      const attempt = pending ?? { operation: crypto.randomUUID(), action, input };
      try { sessionStorage.setItem(storageKey, JSON.stringify(attempt)); } catch { setError("Allow session storage to safely recover this posting."); return; }
      setPending(attempt);
      try {
        await postSupplierCredit(attempt.operation, attempt.action, attempt.input);
        try { sessionStorage.removeItem(storageKey); } catch { /* Replaying the same operation is safe. */ }
        setPending(null); onPosted();
      } catch (failure) {
        if (!pending && failure instanceof CustomerCreditError && !failure.uncertain) {
          try { sessionStorage.removeItem(storageKey); } catch { /* Retain the original operation. */ }
          setPending(null);
        }
        setError(failure instanceof Error ? failure.message : "Posting could not be confirmed.");
      }
    });
  };
  return <Modal isOpen isBusy={busy} onClose={onClose} title={cancelling ? "Cancel payable entry" : "Payable quick entry"} description={cancelling ? "Reverse an incorrect entry. Cancelling cash borrowed reverses its original cash inflow." : "Record a credit expense, cash borrowed or a payment."}>
    {!initial && !pending && <form className="credit-filters" onSubmit={event => { event.preventDefault(); if (term !== search.trim()) { setTerm(search.trim()); setSupplierId(""); setLoading(true); } }}>
      <Input label="Search payable accounts" value={search} maxLength={100} onChange={event => setSearch(event.target.value)} /><Button type="submit" variant="secondary">Search</Button>
    </form>}
    <form className="credit-form" onSubmit={submit}>
      {pending ? <p role="status">Check the original posting before adding another entry.</p> : <fieldset disabled={busy || loading || Boolean(loadError)}>
        <label className="credit-field">Payable account<Select aria-label="Payable account" required value={supplierId} onChange={event => setSupplierId(event.target.value)}>
          <option value="">Choose account</option>{rows.map(row => <option key={row.id} value={row.id}>{row.name} · {row.accountNumber} · {formatCreditAmount(row.dueMinor)}</option>)}
        </Select></label>
        {more && <p>Search for more accounts.</p>}
        {!cancelling && <>
          <label className="credit-field">Entry type<Select aria-label="Payable entry type" value={action} onChange={event => setAction(event.target.value as SupplierPostingAction)}>
            <option value="BILL">Credit expense</option><option value="BORROW">Cash borrowed</option><option value="PAY">Payment against payable</option>
          </Select></label>
          <Input label="Amount" inputMode="decimal" required value={amount} onChange={event => setAmount(event.target.value)} />
          <Input label="Date" type="date" required max={today} value={date} onChange={event => setDate(event.target.value)} />
          {action !== "BILL" && <label className="credit-field">{action === "BORROW" ? "Receiving account" : "Paying account"}<Select aria-label={action === "BORROW" ? "Receiving account" : "Paying account"} value={accountId} onChange={event => setAccountId(event.target.value)} required>
            <option value="">Choose cash/bank</option>{accounts.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </Select></label>}
          <p className="credit-info">{action === "BILL" ? "Operating expenses only, not purchases of inventory, assets or loans. Expense and payable increase; no cash moves." : action === "BORROW" ? "Cash and payable increase. This is not income. Use Payment against payable to repay." : "Cash and payable decrease. No new expense is recorded."}</p>
        </>}
        <Input label={cancelling ? "Cancellation reason" : "Note (optional)"} required={cancelling} maxLength={500} value={note} onChange={event => setNote(event.target.value)} />
      </fieldset>}
      {loading && !pending && <p role="status">Loading accounts…</p>}
      {(error || loadError) && <p role="alert" className="credit-error">{error || loadError}</p>}
      <div className="credit-form-actions"><Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Close</Button>
        <Button type="submit" isLoading={busy} disabled={!pending && (loading || Boolean(loadError) || !supplier)}>{pending ? "Check posting" : cancelling ? "Confirm cancellation" : "Post entry"}</Button></div>
    </form>
  </Modal>;
}

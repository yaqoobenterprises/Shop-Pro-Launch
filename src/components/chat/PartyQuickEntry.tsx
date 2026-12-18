import { useEffect, useState } from "react";
import { parseInputToPaisa } from "../../lib/money";
import { ledgerService } from "../../services/ledgerService";
import { readCustomers, formatCreditAmount } from "../../services/customerCreditService";
import { readSuppliers } from "../../services/partyBalanceService";
import type { CreditCustomer } from "../../types/customerCredit";
import type { SupplierBalance } from "../../services/partyBalanceService";
import type { LedgerAccount } from "../../types/ledger";
import { useCustomerPosting } from "../credit/useCustomerPosting";
import { useSupplierPosting } from "../accounts/useSupplierPosting";
import { Select } from "../common/Select";
import { DatePicker } from "../common/DatePicker";
import { Check } from "lucide-react";

export type PartyAction = "SALE" | "BILL" | "BORROW" | "PAY" | "LEND" | "RECEIVE";
const isReceivable = (action: PartyAction) => ["SALE", "LEND", "RECEIVE"].includes(action);
export const partyActionLabels = {
  SALE: "Credit sale", BILL: "Credit expense", BORROW: "Cash borrowed",
  PAY: "Pay payable", LEND: "Cash lent", RECEIVE: "Receive receivable",
} satisfies Record<PartyAction, string>;
const explanations: Record<PartyAction, string> = {
  SALE: "Income is recorded once. Later collection reduces the receivable.",
  BILL: "Operating expense and payable increase; no cash moves.",
  BORROW: "Cash and payable increase; not income.",
  PAY: "Cash decreases and the payable is settled first; any excess is an advance, not an expense.",
  LEND: "Receivable increases and cash decreases; not an expense.",
  RECEIVE: "Cash increases and the receivable is settled first; any excess is an advance, not income.",
};

export function usePartyQuickEntry(storageScope: string, action: PartyAction | undefined, today: string, date: string, setDate: (date: string) => void, onPosted: () => void) {
  const [amount, setAmount] = useState("");
  const [paid, setPaid] = useState("");
  const [note, setNote] = useState("");
  const [partyId, setPartyId] = useState("");
  const [accountId, setAccountId] = useState("");
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  const [revision, setRevision] = useState(0);
  const [invalid, setInvalid] = useState("");
  const [loaded, setLoaded] = useState<{key: string; rows: (CreditCustomer | SupplierBalance)[]; accounts: LedgerAccount[]; more: boolean; error?: string}>();
  const posted = () => { setAmount(""); setPaid(""); setNote(""); setInvalid(""); setRevision(value => value + 1); onPosted(); };
  const customer = useCustomerPosting(storageScope && `shop-pro:customer-credit:${storageScope}`, posted);
  const supplier = useSupplierPosting(storageScope && `shop-pro:supplier-credit:${storageScope}`, posted);
  const pending = Boolean(customer.pending || supplier.pending);
  const busy = customer.busy || supplier.busy;
  const receivable = Boolean(action && isReceivable(action));
  const key = `${storageScope}:${action}:${term}:${revision}`;
  const data = loaded?.key === key ? loaded : undefined;
  const accounts = data?.accounts || [];
  const account = accountId ? accounts.find(item => item.id === accountId) : accounts.find(item => item.is_default) || accounts[0];
  const selected = data?.rows.find(row => row.id === partyId);
  const received = parseInputToPaisa(paid || "0", { allowZero: true });
  const needsAccount = action !== "BILL" && (action !== "SALE" || received.paisa > 0);
  useEffect(() => {
    if (!storageScope || !action || pending) return;
    let active = true;
    Promise.all([
      receivable ? readCustomers({ search: term, scope: "all", state: "active" }) : readSuppliers(term),
      action === "BILL" ? Promise.resolve([]) : ledgerService.getPaymentAccounts({ requireCloudSource: true }),
    ]).then(([list, money]) => {
      if (active) setLoaded({ key, rows: list.rows.filter(row => row.active), accounts: money.filter(row => row.is_active), more: list.hasMore });
    }).catch(failure => {
      if (active) setLoaded({ key, rows: [], accounts: [], more: false, error: failure instanceof Error ? failure.message : "Accounts could not load." });
    });
    return () => { active = false; };
  }, [storageScope, action, receivable, term, key, pending]);
  const resetSelection = () => { setPartyId(""); setSearch(""); setTerm(""); setInvalid(""); setPaid(""); customer.clearError(); supplier.clearError(); };
  const submit = () => {
    if (busy || !storageScope) return;
    if (customer.pending) { void customer.submit(); return; }
    if (supplier.pending) { void supplier.submit(); return; }
    if (!action || !selected || !data || data.error) return;
    setInvalid("");
    const parsed = parseInputToPaisa(amount);
    if (!parsed.isValid || parsed.paisa <= 0 || parsed.paisa > 99_999_999_999_999 || !date || date > today) { setInvalid("Enter a valid amount and date."); return; }
    if (action === "SALE" && (!received.isValid || received.paisa > parsed.paisa)) { setInvalid("Received now must be between zero and the sale total."); return; }
    if (needsAccount && !account) { setInvalid("Choose an active cash/bank account."); return; }
    const input = { amountMinor: String(parsed.paisa), date, note: note.trim(), ...(needsAccount && account ? { accountId: account.id } : {}) };
    switch (action) {
      case "SALE": case "LEND": case "RECEIVE":
        void customer.submit({ action, data: { ...input, customerId: selected.id, ...(action === "SALE" ? { paidMinor: String(received.paisa) } : {}) } });
        break;
      case "BILL": case "BORROW": case "PAY":
        void supplier.submit(action, { ...input, supplierId: selected.id, ...(action === "BILL" ? { classification: "OPERATING_EXPENSE" } : {}) });
    }
  };
  return { amount, setAmount, paid, setPaid, date, setDate, note, setNote, partyId, setPartyId, account, setAccountId, accounts,
    search, setSearch, searchAccounts: () => { setPartyId(""); setTerm(search.trim()); setRevision(value => value + 1); },
    data, selected, receivable, needsAccount, busy, pending, submit, resetSelection, error: invalid || customer.error || supplier.error, today };
}

export function PartyQuickFields({ action, entry, disabled }: { action?: PartyAction; entry: ReturnType<typeof usePartyQuickEntry>; disabled: boolean }) {
  const e = entry;
  if (e.pending) return <><p role="status">An earlier account posting needs confirmation. Check it before recording another entry.</p>
    {e.error && <p className="cashbook-inline-error" role="alert">{e.error}</p>}<div className="cashbook-submit"><button type="submit" className="button button-primary" disabled={disabled || e.busy}>{e.busy ? "Working…" : "Check posting"}</button></div></>;
  if (!action && !e.busy) return null;
  const partyLabel = e.receivable ? "Receivable account" : "Payable account";
  const moneyLabel = action === "PAY" || action === "LEND" ? "Paying account" : "Receiving account";
  return <>
    <fieldset disabled={disabled || e.busy || !e.data || Boolean(e.data.error)}>
      <div className="cashbook-entry-fields">
        <label className="cashbook-amount-field"><span>Amount</span><span className="cashbook-amount-input"><input aria-label="Amount" inputMode="decimal" value={e.amount} onChange={event => e.setAmount(event.target.value)} /></span></label>
        <div className="cashbook-field cashbook-category-field"><span>{partyLabel}</span>
          <Select aria-label={partyLabel} className="cashbook-custom-control" value={e.selected?.id || ""} searchable onChange={event => e.setPartyId(event.target.value)}>
            <option value="">Choose account</option>{e.data?.rows.map(row => <option key={row.id} value={row.id}>{row.name} · {row.accountNumber} · {formatCreditAmount(row.dueMinor)}</option>)}
          </Select>
        </div>
        {(e.data?.more || e.search) && <div className="cashbook-field cashbook-category-field"><span>Find account by name or phone</span><div className="cashbook-party-search"><input aria-label="Find account" value={e.search} maxLength={100} onChange={event => e.setSearch(event.target.value)} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); e.searchAccounts(); } }} /><button type="button" className="button button-secondary" onClick={e.searchAccounts}>Search</button></div></div>}
        {e.data?.more && <small>More accounts match. Narrow your search.</small>}
        <div className="cashbook-field"><span>Date</span><DatePicker ariaLabel="Date" className="cashbook-custom-control" required max={e.today} value={e.date} onChange={e.setDate} /></div>
        {action === "SALE" && <label><span>Received now (optional)</span><input aria-label="Received now" inputMode="decimal" value={e.paid} onChange={event => e.setPaid(event.target.value)} /></label>}
        {e.needsAccount && <div className="cashbook-field"><span>{moneyLabel}</span><Select aria-label={moneyLabel} className="cashbook-custom-control" value={e.account?.id || ""} onChange={event => e.setAccountId(event.target.value)}><option value="">Choose cash/bank</option>{e.accounts.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></div>}
        <label className="cashbook-note-field"><span>Note <small>Optional</small></span><input aria-label="Description" maxLength={500} value={e.note} onChange={event => e.setNote(event.target.value)} /></label>
      </div>
      {action && <p className="cashbook-party-help">{explanations[action]}</p>}
    </fieldset>
    {!e.data && !e.busy && <p role="status">Loading accounts…</p>}
    {e.data?.error && <div className="cashbook-inline-error" role="alert"><span>{e.data.error}</span><button type="button" onClick={e.searchAccounts}>Retry</button></div>}
    {e.error && <p className="cashbook-inline-error" role="alert">{e.error}</p>}
    <div className="cashbook-submit"><button type="submit" className="button button-primary" disabled={disabled || e.busy || !e.selected || Boolean(e.data?.error) || (e.needsAccount && !e.account)}><Check size={17} aria-hidden="true" />{e.busy ? "Working…" : "Post entry"}</button></div>
  </>;
}

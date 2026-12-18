import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { useApp } from "../../context/AppContext";
import { ledgerService } from "../../services/ledgerService";
import { readCustomers, formatCreditAmount } from "../../services/customerCreditService";
import type { CreditCustomer } from "../../types/customerCredit";
import type { LedgerAccount } from "../../types/ledger";
import { Modal } from "../common/Modal";
import { Button } from "../common/Button";
import { Input } from "../common/Input";
import { CustomerCreditForm, type CreditForm } from "./CustomerCreditForm";
import { useCustomerPosting } from "./useCustomerPosting";
import "./customer-credit.css";

export function CustomerQuickEntry({ onClose, onPosted }: { onClose: () => void; onPosted: () => void }) {
  const { user, organization, isDemoMode } = useAuth();
  if (!user || isDemoMode || !["OWNER", "MANAGER"].includes(user.role)) return null;
  return <QuickEntryWorkspace key={user.id + ":" + organization.id} storageKey={`shop-pro:customer-credit:${organization.id}:${user.id}`}
    onClose={onClose} onPosted={onPosted} />;
}

function QuickEntryWorkspace({ storageKey, onClose, onPosted }: { storageKey: string; onClose: () => void; onPosted: () => void }) {
  const { setCurrentView } = useApp();
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  const [customers, setCustomers] = useState<CreditCustomer[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [selected, setSelected] = useState("");
  const [form, setForm] = useState<CreditForm>();
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [accounts, setAccounts] = useState<LedgerAccount[]>([]);
  const [accountError, setAccountError] = useState("");
  const epoch = useRef(0), accountEpoch = useRef(0);
  const posting = useCustomerPosting(storageKey, onPosted);
  const load = useCallback(async () => {
    const request = ++epoch.current;
    setLoading(true); setListError(""); setSelected(""); setCustomers([]);
    try {
      const result = await readCustomers({ search: term, state: "active", scope: "all" });
      if (epoch.current === request) { setCustomers(result.rows.filter(row => row.active)); setHasMore(result.hasMore); }
    } catch (failure) {
      if (epoch.current === request) setListError(failure instanceof Error ? failure.message : "Customers could not be loaded.");
    } finally { if (epoch.current === request) setLoading(false); }
  }, [term]);
  const loadAccounts = useCallback(async () => {
    const request = ++accountEpoch.current;
    setAccountError(""); setAccounts([]);
    try {
      const result = await ledgerService.getPaymentAccounts({ requireCloudSource: true });
      if (accountEpoch.current === request) setAccounts(result.filter(account => account.is_active));
    } catch { if (accountEpoch.current === request) setAccountError("Payment accounts could not load."); }
  }, []);
  const cancel = useCallback(() => { epoch.current++; }, []);
  useEffect(() => { void load(); return cancel; }, [load, cancel]);
  const cancelAccounts = useCallback(() => { accountEpoch.current++; }, []);
  useEffect(() => { void loadAccounts(); return cancelAccounts; }, [loadAccounts, cancelAccounts]);
  const customer = customers.find(row => row.id === selected);
  if (form) return <CustomerCreditForm form={form} accounts={accounts} accountError={accountError}
    onRetryAccounts={() => void loadAccounts()} busy={posting.busy} unconfirmed={Boolean(posting.pending)}
    error={posting.error} onSubmit={request => void posting.submit(request)} onClose={onClose} />;
  return <Modal isOpen isBusy={posting.busy} onClose={onClose} title="Receivable quick entry" description="Choose an account, then record a sale, cash lent or a collection.">
    {posting.pending ? <div className="credit-info"><p role="status">An earlier posting needs confirmation. Check it before recording another entry.</p>
      <Button type="button" isLoading={posting.busy} onClick={() => void posting.submit()}>Check posting</Button></div> : <>
      <form className="credit-filters" onSubmit={event => { event.preventDefault(); if (term === search.trim()) void load(); else setTerm(search.trim()); }}>
        <Input label="Search customers" maxLength={100} value={search} onChange={event => setSearch(event.target.value)} />
        <Button type="submit" variant="secondary" disabled={loading}>Search</Button>
      </form>
      {loading && <p role="status">Loading customers…</p>}
      {listError && <p className="credit-error" role="alert">{listError} <button type="button" onClick={() => void load()}>Retry</button></p>}
      <label className="credit-field">Receivable account
        <select className="workspace-control" value={selected} onChange={event => setSelected(event.target.value)} disabled={loading}>
          <option value="">Choose customer</option>
          {customers.map(row => <option key={row.id} value={row.id}>{row.name} · {row.accountNumber} · {formatCreditAmount(row.dueMinor)}</option>)}
        </select>
      </label>
      {hasMore && <p className="credit-help">More customers match. Narrow the search by name or phone.</p>}
      <div className="credit-form-actions">
        <Button type="button" variant="secondary" onClick={() => { onClose(); setCurrentView("credit"); }}>Manage accounts</Button>
        <Button type="button" disabled={!customer || loading} onClick={() => { if (customer) setForm({ kind: "SALE", customer }); }}>New credit sale</Button>
        <Button type="button" variant="secondary" disabled={!customer || loading} onClick={() => { if (customer) setForm({ kind: "LEND", customer }); }}>Cash lent</Button>
        <Button type="button" variant="secondary" disabled={!customer || loading} onClick={() => { if (customer) setForm({ kind: "RECEIVE", customer }); }}>Receive payment</Button>
      </div>
    </>}
    {posting.error && <p className="credit-error" role="alert">{posting.error}</p>}
  </Modal>;
}

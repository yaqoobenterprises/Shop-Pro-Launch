import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { useLedgerRefresh } from "../../hooks/useLedgerRefresh";
import { readSuppliers, type SupplierList, type SupplierAction, type SupplierBalance } from "../../services/partyBalanceService";
import { formatCreditAmount } from "../../services/customerCreditService";
import { WorkspacePageHeader } from "../layout/WorkspacePageHeader";
import { Button } from "../common/Button";
import { Input } from "../common/Input";
import { SupplierOpeningForm } from "./SupplierOpeningForm";
import { SupplierStatement } from "./SupplierStatement";
import "../credit/customer-credit.css";

export function SupplierBalances({onLedger,initialId}: {onLedger?: (number:string)=>void;initialId?:string|null} = {}) {
  const { organization, user } = useAuth();
  const [form, setForm] = useState<{ action: SupplierAction; supplier?: SupplierBalance }>();
  const [state, setState] = useState<"active" | "archived">("active");
  const [selected, setSelected] = useState<string | null>(initialId || null);
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  const [list, setList] = useState<SupplierList>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const epoch = useRef(0);
  const load = useCallback(async (after?: SupplierList["cursor"]) => {
    const request = ++epoch.current;
    setLoading(true); setError(""); setList(undefined);
    try {
      const data = await readSuppliers(term, after, state);
      if (epoch.current === request) setList(data);
    } catch (failure) {
      if (epoch.current === request) setError(failure instanceof Error ? failure.message : "Payables could not be loaded.");
    } finally { if (epoch.current === request) setLoading(false); }
  }, [term, state]);
  const cancel = useCallback(() => { epoch.current++; }, []);
  useEffect(() => { void load(); return cancel; }, [load, cancel]);
  useLedgerRefresh(load, organization.id);
  return <div className="sp-workspace-page credit-workspace">
    <WorkspacePageHeader view="accounts" description="Payables · money we owe" actions={
      <><Button type="button" variant="secondary" disabled={loading} onClick={() => void load()}>Refresh</Button>
      <Button type="button" onClick={() => setForm({ action: "CREATE" })}>Add payable account</Button></>} />
    {form && user && <SupplierOpeningForm key={form.action + (form.supplier?.id || "")} action={form.action} supplier={form.supplier}
      storageKey={`shop-pro:supplier-opening:${organization.id}:${user.id}`} onClose={() => setForm(undefined)}
      onPosted={supplier => { setForm(undefined); setSelected(supplier.active ? supplier.id : null); void load(); }} />}
    {selected ? <SupplierStatement key={selected} id={selected} onBack={() => setSelected(null)} onLedger={onLedger} onManage={(action, supplier) => setForm({ action, supplier })} /> : <>
    <dl className="credit-metrics">
      <div><dt>Total payable</dt><dd>{list ? formatCreditAmount(list.summary.dueMinor) : "—"}</dd></div>
      <div><dt>Overdue</dt><dd>{list ? formatCreditAmount(list.summary.overdueMinor) : "—"}</dd></div>
      <div><dt>Advances paid</dt><dd>{list ? formatCreditAmount(list.summary.advanceMinor) : "—"}</dd></div>
    </dl>
    <form className="credit-filters" onSubmit={e => { e.preventDefault(); if (term === search.trim()) void load(); else setTerm(search.trim()); }}>
      <Input label="Search payable accounts" maxLength={100} value={search} onChange={e => setSearch(e.target.value)} />
      <Button type="submit" variant="secondary" disabled={loading}>Search</Button>
      <label className="credit-field">Account status<select value={state} onChange={event => setState(event.target.value as "active" | "archived")}><option value="active">Active</option><option value="archived">Removed</option></select></label>
    </form>
    {loading && <p role="status">Loading payable accounts…</p>}
    {error && <p role="alert" className="credit-error">{error} <button type="button" onClick={() => void load()}>Retry</button></p>}
    {list && <section aria-label="Payable accounts" className="credit-customer-list">
      {list.rows.length === 0 ? <p className="credit-empty">No matching payable accounts.</p> :
        <ul>{list.rows.map(row => <li key={row.id}><button type="button" className="credit-customer-row" onClick={() => setSelected(row.id)}>
          <span className="credit-customer-name"><strong>{row.name}</strong><small>{row.accountNumber}{row.phone ? ` · ${row.phone}` : ""}</small></span>
          <span className="credit-customer-balance"><strong>{formatCreditAmount(row.dueMinor)}</strong><small>outstanding</small></span>
          <span className="credit-customer-advance"><strong>{formatCreditAmount(row.advanceMinor)}</strong><small>advance</small></span>
        </button></li>)}</ul>}
      {list.hasMore && <Button type="button" variant="secondary" onClick={() => void load(list.cursor)}>Next page</Button>}
      <Button type="button" variant="ghost" onClick={() => void load()}>First page</Button>
    </section>}
    </>}
  </div>;
}

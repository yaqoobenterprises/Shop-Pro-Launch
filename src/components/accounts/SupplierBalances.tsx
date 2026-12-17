import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { useLedgerRefresh } from "../../hooks/useLedgerRefresh";
import { readSuppliers, type SupplierList } from "../../services/partyBalanceService";
import { formatCreditAmount } from "../../services/customerCreditService";
import { WorkspacePageHeader } from "../layout/WorkspacePageHeader";
import { Button } from "../common/Button";
import { Input } from "../common/Input";
import "../credit/customer-credit.css";

export function SupplierBalances() {
  const { organization } = useAuth();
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
      const data = await readSuppliers(term, after);
      if (epoch.current === request) setList(data);
    } catch (failure) {
      if (epoch.current === request) setError(failure instanceof Error ? failure.message : "Payables could not be loaded.");
    } finally { if (epoch.current === request) setLoading(false); }
  }, [term]);
  useEffect(() => { void load(); return () => { epoch.current++; }; }, [load]);
  useLedgerRefresh(load, organization.id);
  return <div className="sp-workspace-page credit-workspace">
    <WorkspacePageHeader view="accounts" description="Payables · outstanding supplier balances" actions={
      <Button type="button" variant="secondary" disabled={loading} onClick={() => void load()}>Refresh</Button>} />
    <p className="credit-accounting-note">Supplier balances are read-only until bill and settlement posting is reconciled with Cash Book reports.</p>
    <dl className="credit-metrics">
      <div><dt>Total payable</dt><dd>{list ? formatCreditAmount(list.summary.dueMinor) : "—"}</dd></div>
      <div><dt>Overdue</dt><dd>{list ? formatCreditAmount(list.summary.overdueMinor) : "—"}</dd></div>
      <div><dt>Supplier advances</dt><dd>{list ? formatCreditAmount(list.summary.advanceMinor) : "—"}</dd></div>
    </dl>
    <form className="credit-filters" onSubmit={e => { e.preventDefault(); if (term === search.trim()) void load(); else setTerm(search.trim()); }}>
      <Input label="Search suppliers" maxLength={100} value={search} onChange={e => setSearch(e.target.value)} />
      <Button type="submit" variant="secondary" disabled={loading}>Search</Button>
    </form>
    {loading && <p role="status">Loading supplier balances…</p>}
    {error && <p role="alert" className="credit-error">{error} <button type="button" onClick={() => void load()}>Retry</button></p>}
    {list && <section aria-label="Supplier accounts" className="credit-customer-list">
      {list.rows.length === 0 ? <p className="credit-empty">No matching supplier accounts.</p> :
        <ul>{list.rows.map(row => <li key={row.id}><div className="credit-customer-row">
          <span className="credit-customer-name"><strong>{row.name}</strong><small>{row.phone}</small></span>
          <span className="credit-customer-balance"><strong>{formatCreditAmount(row.dueMinor)}</strong><small>outstanding</small></span>
          <span className="credit-customer-advance"><strong>{formatCreditAmount(row.advanceMinor)}</strong><small>advance</small></span>
        </div></li>)}</ul>}
      {list.hasMore && <Button type="button" variant="secondary" onClick={() => void load(list.cursor)}>Next page</Button>}
      <Button type="button" variant="ghost" onClick={() => void load()}>First page</Button>
    </section>}
  </div>;
}

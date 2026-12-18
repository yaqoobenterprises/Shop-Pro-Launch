import { useState } from "react";
import { ChevronRight, Search } from "lucide-react";
import { useApp } from "../../context/AppContext";
import { useAuth } from "../../context/AuthContext";
import { Button } from "../common/Button";
import { Input } from "../common/Input";
import { WorkspacePageHeader } from "../layout/WorkspacePageHeader";
import { useAccountCatalog } from "./useAccountCatalog";
import "../credit/customer-credit.css";
import "./account-ledgers.css";

const groups = [
  ["Asset", "Assets"], ["Liability", "Liabilities"], ["Equity", "Equity"],
  ["Income", "Revenue"], ["Expense", "Expenses"], ["Review", "Review"],
] as const;

export function AccountChartWorkspace() {
  const { user, isDemoMode } = useAuth();
  if (!user || isDemoMode || !["OWNER", "MANAGER"].includes(user.role)) {
    return <div className="sp-workspace-page"><WorkspacePageHeader view="chart" /><p>Owner or manager access is required.</p></div>;
  }
  return <AccountChart key={user.id + ":" + user.organization_id} organizationId={user.organization_id} />;
}

function AccountChart({ organizationId }: { organizationId: string }) {
  const { setCurrentView, openAccountLedger } = useApp();
  const catalog = useAccountCatalog(organizationId);
  const [group, setGroup] = useState("");
  const matching = catalog.accounts.filter(account => !group || account.kind === group);

  return <div className="sp-workspace-page credit-workspace">
    <WorkspacePageHeader view="chart" actions={<Button variant="secondary" onClick={() => setCurrentView("accounts")}>Cash &amp; bank</Button>} />
    <AccountCatalogSearch catalog={catalog} />
    <section className="account-chart" aria-label="Chart of Accounts">
      <div className="account-chart-heading account-filter" role="group" aria-label="Account group">
        <button type="button" aria-pressed={!group} onClick={() => setGroup("")}>All accounts</button>
        {groups.map(([kind, label]) => <button key={kind} type="button" aria-pressed={group === kind} onClick={() => setGroup(kind)}>{label}</button>)}
      </div>
      {groups.map(([kind, label]) => {
        const accounts = matching.filter(account => account.kind === kind);
        return accounts.length > 0 && <section className="account-chart-group" key={kind}>
          <h2>{label}</h2>
          <ul>{accounts.map(account => <li key={account.accountNumber}>
            <button type="button" onClick={() => openAccountLedger({ number: account.accountNumber })}>
              <span className="account-chart-code">{account.accountNumber}</span>
              <span>{account.name}{!account.active && <small>Archived</small>}</span>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </li>)}</ul>
        </section>;
      })}
      {!catalog.loading && !catalog.error && matching.length === 0 && <p className="account-chart-empty">No accounts match.</p>}
    </section>
  </div>;
}

export function AccountCatalogSearch({ catalog, hideWhenComplete = false }: {
  catalog: ReturnType<typeof useAccountCatalog>; hideWhenComplete?: boolean;
}) {
  return <>
    {(!hideWhenComplete || catalog.more || catalog.term || catalog.search) &&
      <form className="ledger-search-form" onSubmit={event => { event.preventDefault(); catalog.applySearch(); }}>
        <Input label="Find account" leftIcon={<Search size={16} aria-hidden="true" />} type="search" value={catalog.search} maxLength={100} onChange={event => catalog.setSearch(event.target.value)} />
        <Button type="submit" variant="secondary" disabled={catalog.loading}>Search</Button>
      </form>}
    {catalog.loading && <p role="status">Loading accounts…</p>}
    {catalog.error && <p className="credit-error" role="alert">{catalog.error} <button type="button" onClick={() => void catalog.load()}>Retry</button></p>}
  </>;
}

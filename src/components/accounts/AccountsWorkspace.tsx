import { useAuth } from "../../context/AuthContext";
import { useApp, type AccountSection } from "../../context/AppContext";
import { WorkspaceToolbar } from "../layout/WorkspaceChrome";
import { AccountsView } from "./AccountsView";
import { CustomerCreditView } from "../credit/CustomerCreditView";
import { SupplierBalances } from "./SupplierBalances";
import { AccountLedgers } from "./AccountLedgers";
import { isFeatureEnabled } from "../../config/features";
import "./accounts-workspace.css";

const sections: { id: AccountSection; label: string }[] = [
  { id: "assets", label: "Current assets" },
  { id: "receivables", label: "Receivables" },
  { id: "payables", label: "Payables" },
];

export function AccountsWorkspace() {
  const { user, isDemoMode } = useAuth();
  return <AccountSections key={user?.id + ":" + user?.organization_id + ":" + isDemoMode} />;
}

function AccountSections() {
  const { user, isDemoMode } = useAuth();
  const { accountSection, setAccountSection, openAccountLedger: openLedger, ledgerTarget,creditCustomerId } = useApp();
  const canViewParties = !isDemoMode && (user?.role === "OWNER" || user?.role === "MANAGER");
  const accounting=isFeatureEnabled("accounting");
  const target=ledgerTarget?.number || ledgerTarget?.sourceId;
  if(accounting && canViewParties && user && (target || accountSection==="chart")) {
    return <AccountLedgers key={target || "chart"} initialNumber={ledgerTarget?.number} initialSourceId={ledgerTarget?.sourceId}
      organizationId={user.organization_id} embedded />;
  }
  const section = canViewParties ? accountSection : "assets";
  const tabs=accounting ?
    [...sections.filter(item=>item.id==="assets" || item.id===section),{id:"chart" as const,label:"Chart of accounts"}] : sections;
  return <>
    {canViewParties && <WorkspaceToolbar className="accounts-section-toolbar">
      <div role="group" aria-label="Account types" className="flex flex-wrap gap-2">
        {tabs.map(item => <button key={item.id} type="button"
          className={section === item.id ? "button button-primary" : "button button-secondary"}
          aria-pressed={section === item.id} onClick={() => setAccountSection(item.id)}>{item.label}</button>)}
      </div>
    </WorkspaceToolbar>}
    {section === "receivables" ? <CustomerCreditView embedded onLedger={number=>openLedger({number})} /> :
      section === "payables" ? <SupplierBalances key={creditCustomerId || ""} initialId={creditCustomerId} onLedger={number=>openLedger({number})} /> :
      <AccountsView onLedger={canViewParties ? sourceId=>openLedger({sourceId}) : undefined} />}
  </>;
}

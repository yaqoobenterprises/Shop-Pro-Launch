import { useState } from "react";
import { AccountLedgers } from "./AccountLedgers";
import { useAuth } from "../../context/AuthContext";
import { useApp, type AccountSection } from "../../context/AppContext";
import { WorkspaceToolbar } from "../layout/WorkspaceChrome";
import { AccountsView } from "./AccountsView";
import { CustomerCreditView } from "../credit/CustomerCreditView";
import { SupplierBalances } from "./SupplierBalances";
import "./accounts-workspace.css";

const sections: { id: AccountSection; label: string }[] = [
  { id: "assets", label: "Current assets" },
  { id: "receivables", label: "Receivables" },
  { id: "payables", label: "Payables" },
  { id: "ledgers", label: "Ledgers" },
];

export function AccountsWorkspace() {
  const { user, isDemoMode } = useAuth();
  return <AccountSections key={user?.id + ":" + user?.organization_id + ":" + isDemoMode} />;
}

function AccountSections() {
  const { user, isDemoMode } = useAuth();
  const [ledgerTarget,setLedgerTarget]=useState<{number?:string;sourceId?:string}>({});
  const { accountSection, setAccountSection } = useApp();
  const canViewParties = !isDemoMode && (user?.role === "OWNER" || user?.role === "MANAGER");
  const section = canViewParties ? accountSection : "assets";
  const openLedger=(target:{number?:string;sourceId?:string})=>{setLedgerTarget(target);setAccountSection("ledgers");};
  return <>
    {canViewParties && <WorkspaceToolbar className="accounts-section-toolbar">
      <div role="group" aria-label="Account types" className="flex flex-wrap gap-2">
        {sections.map(item => <button key={item.id} type="button"
          className={section === item.id ? "button button-primary" : "button button-secondary"}
          aria-pressed={section === item.id} onClick={() => {setLedgerTarget({});setAccountSection(item.id);}}>{item.label}</button>)}
      </div>
    </WorkspaceToolbar>}
    {section === "receivables" ? <CustomerCreditView embedded onLedger={number=>openLedger({number})} /> :
      section === "payables" ? <SupplierBalances onLedger={number=>openLedger({number})} /> :
      section === "ledgers" && user ? <AccountLedgers key={ledgerTarget.number||ledgerTarget.sourceId||"list"} initialNumber={ledgerTarget.number} initialSourceId={ledgerTarget.sourceId} organizationId={user.organization_id} /> :
      <AccountsView onLedger={canViewParties ? sourceId=>openLedger({sourceId}) : undefined} />}
  </>;
}

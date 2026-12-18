import { useAuth } from "../../context/AuthContext";
import { useApp } from "../../context/AppContext";
import { WorkspacePageHeader } from "../layout/WorkspacePageHeader";
import { AccountLedgers } from "./AccountLedgers";
import { isFeatureEnabled } from "../../config/features";

export function LedgersWorkspace() {
  const { user, isDemoMode } = useAuth();
  const { ledgerTarget } = useApp();
  if (!user || isDemoMode || !["OWNER", "MANAGER"].includes(user.role)) {
    return <div className="sp-workspace-page"><WorkspacePageHeader view="ledgers" /><p>Owner or manager access is required.</p></div>;
  }
  return <AccountLedgers key={user.id + ":" + user.organization_id + ":" + (ledgerTarget.number || ledgerTarget.sourceId || "list")}
    organizationId={user.organization_id} initialNumber={ledgerTarget.number} initialSourceId={ledgerTarget.sourceId} canSettle={isFeatureEnabled("accounting")} />;
}

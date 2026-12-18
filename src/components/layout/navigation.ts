import { BookOpenText, NotebookText, ChartNoAxesCombined, LayoutDashboard, ListFilter, MessageCircle, Package, Settings2, WalletCards, Users } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import type { AppView } from "../../context/AppContext";
import { isFeatureEnabled } from "../../config/features";
import { inventoryEnabled } from "../../config/inventory";
import { type TranslationKey, useI18n } from "../../i18n";

export const workspaceViews = {
  dashboard: { label: "nav.overview", icon: LayoutDashboard, group: "Workspace" },
  chat: { label: "nav.ledger", icon: BookOpenText, group: "Workspace" },
  sales: { label: "nav.entries", icon: ListFilter, group: "Workspace" },
  credit: { label: "nav.credit", icon: Users, group: "Workspace" },
  inventory: { label: "nav.inventory", icon: Package, group: "Workspace" },
  accounts: { label: "nav.accounts", icon: WalletCards, group: "Workspace" },
  ledgers: { label: "nav.ledgers", icon: NotebookText, group: "Workspace" },
  people: { label: "nav.people", icon: Users, group: "Workspace" },
  reports: { label: "nav.reports", icon: ChartNoAxesCombined, group: "Insights" },
  ai: { label: "nav.ledgermate", icon: MessageCircle, group: "Insights" },
  settings: { label: "nav.settings", icon: Settings2, group: "Manage" },
} satisfies Record<AppView, { label: TranslationKey; icon: typeof LayoutDashboard; group: string }>;

const visibleViews = (Object.keys(workspaceViews) as AppView[]).filter(view =>
  view !== "settings" && view !== "credit" && (view !== "inventory" || inventoryEnabled) && (view !== "ai" || isFeatureEnabled("chatQueries")),
);

export function useWorkspaceNavigation() {
  const { t } = useI18n();
  const { user, isDemoMode } = useAuth();
  const accounting=isFeatureEnabled("accounting");
  const canManage=!isDemoMode && ["OWNER","MANAGER"].includes(user?.role || "");
  return visibleViews.filter(id=>{
    if(id==="people") return accounting && canManage;
    if(id==="ledgers") return !accounting && canManage;
    if(id==="ai") return !accounting;
    return true;
  }).map(id => ({ ...workspaceViews[id], id, label: t(workspaceViews[id].label) }));
}

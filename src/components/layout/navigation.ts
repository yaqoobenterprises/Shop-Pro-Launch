import { lazy, type ComponentType } from "react";
import { ArrowDownLeft, ArrowUpRight, BookOpenText, ChartNoAxesCombined, LayoutDashboard, ListFilter, MessageCircle, Package, Settings2, Truck, UsersRound, WalletCards } from "lucide-react";
import type { AppView } from "../../context/AppContext";
import { isFeatureEnabled } from "../../config/features";
import { inventoryEnabled } from "../../config/inventory";
import { type TranslationKey, useI18n } from "../../i18n";

export const workspaceViews = {
  dashboard: { label: "nav.overview", icon: LayoutDashboard, group: "Workspace",
    component: lazy(() => import("../dashboard/LedgerDashboardView").then(module => ({ default: module.LedgerDashboardView }))) },
  chat: { label: "nav.ledger", icon: BookOpenText, group: "Workspace",
    component: lazy(() => import("../chat/ChatView").then(module => ({ default: module.ChatView }))) },
  sales: { label: "nav.entries", icon: ListFilter, group: "Workspace",
    component: lazy(() => import("../sales/TransactionsExplorerView").then(module => ({ default: module.TransactionsExplorerView }))) },
  inventory: { label: "nav.inventory", icon: Package, group: "Operations",
    component: lazy(() => import("../inventory/InventoryView").then(module => ({ default: module.InventoryView }))) },
  customers: { label: "nav.customers", icon: UsersRound, group: "Operations",
    component: lazy(() => import("../inventory/InventoryBooksView").then(module => ({ default: module.CustomersView }))) },
  suppliers: { label: "nav.suppliers", icon: Truck, group: "Operations",
    component: lazy(() => import("../inventory/InventoryBooksView").then(module => ({ default: module.SuppliersView }))) },
  receivables: { label: "nav.receivables", icon: ArrowDownLeft, group: "Operations",
    component: lazy(() => import("../inventory/InventoryBooksView").then(module => ({ default: module.ReceivablesView }))) },
  payables: { label: "nav.payables", icon: ArrowUpRight, group: "Operations",
    component: lazy(() => import("../inventory/InventoryBooksView").then(module => ({ default: module.PayablesView }))) },
  accounts: { label: "nav.accounts", icon: WalletCards, group: "Workspace",
    component: lazy(() => import("../accounts/AccountsView").then(module => ({ default: module.AccountsView }))) },
  reports: { label: "nav.reports", icon: ChartNoAxesCombined, group: "Insights",
    component: lazy(() => import("../reports/LedgerReportsView").then(module => ({ default: module.LedgerReportsView }))) },
  ai: { label: "nav.ledgermate", icon: MessageCircle, group: "Insights",
    component: lazy(() => import("../chat/LedgerMateView").then(module => ({ default: module.LedgerMateView }))) },
  settings: { label: "nav.settings", icon: Settings2, group: "Manage",
    component: lazy(() => import("../settings/LedgerSettingsView").then(module => ({ default: module.LedgerSettingsView }))) },
} satisfies Record<AppView, { label: TranslationKey; icon: typeof LayoutDashboard; group: string; component: ComponentType }>;

function isViewVisible(view: AppView) {
  return (workspaceViews[view].group !== "Operations" || inventoryEnabled) && (view !== "ai" || isFeatureEnabled("chatQueries"));
}

export function resolveWorkspaceView(view: AppView): AppView {
  return isViewVisible(view) ? view : "chat";
}

const visibleViews = (Object.keys(workspaceViews) as AppView[]).filter(isViewVisible);

export function useWorkspaceNavigation() {
  const { t } = useI18n();
  return visibleViews.map(id => {
    const { label, icon, group } = workspaceViews[id];
    return { id, label: t(label), icon, group };
  });
}

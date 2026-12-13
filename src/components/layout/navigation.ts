import { BookOpenText, ChartNoAxesCombined, LayoutDashboard, ListFilter, MessageCircle, Settings2, WalletCards, Boxes, UsersRound, Truck } from "lucide-react";
import type { AppView } from "../../context/AppContext";
import { isFeatureEnabled } from "../../config/features";
export const navigation: { id: AppView; label: string; icon: typeof LayoutDashboard; group: string }[] = [
  { id: "dashboard", label: "Overview", icon: LayoutDashboard, group: "Workspace" },
  { id: "chat", label: "Cashbook", icon: BookOpenText, group: "Workspace" },
  { id: "sales", label: "Entries", icon: ListFilter, group: "Workspace" },
  { id: "accounts", label: "Cash & bank", icon: WalletCards, group: "Workspace" },
  { id: "inventory", label: "Inventory", icon: Boxes, group: "Workspace" },
  { id: "customers", label: "Customers", icon: UsersRound, group: "Workspace" },
  { id: "suppliers", label: "Suppliers", icon: Truck, group: "Workspace" },
  { id: "reports", label: "Reports", icon: ChartNoAxesCombined, group: "Insights" },
  ...(isFeatureEnabled("chatQueries") ? [{ id: "ai" as AppView, label: "LedgerMate", icon: MessageCircle, group: "Insights" }] : []),
  { id: "settings", label: "Settings", icon: Settings2, group: "Manage" },
];

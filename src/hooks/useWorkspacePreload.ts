import { useEffect } from "react";

export function useWorkspacePreload() {
  useEffect(() => {
    // Warm the frequently used page code, not financial requests, after startup.
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType || "")) return;
    const warm = () => { void Promise.allSettled([import("../components/chat/CashbookView"), import("../components/dashboard/LedgerDashboardView"), import("../components/sales/TransactionsExplorerView")]); };
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(warm);
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(warm, 1000);
    return () => window.clearTimeout(id);
  }, []);
}

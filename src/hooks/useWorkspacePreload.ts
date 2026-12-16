import { useEffect } from "react";
import { WORKSPACE_READ_READY_EVENT } from "../context/WorkspaceReadCache";

export function useWorkspacePreload() {
  useEffect(() => {
    // Warm the frequently used page code, not financial requests, after startup.
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (connection?.saveData || /(^|-)2g$|3g/.test(connection?.effectiveType || "")) return;
    const warm = () => { void Promise.allSettled([import("../components/chat/CashbookView"), import("../components/dashboard/LedgerDashboardView"), import("../components/sales/TransactionsExplorerView")]); };
    let idle: number | undefined, timer: number | undefined;
    const ready = () => {
      window.removeEventListener(WORKSPACE_READ_READY_EVENT, ready);
      if (typeof window.requestIdleCallback === "function") idle = window.requestIdleCallback(warm);
      else timer = window.setTimeout(warm, 1000);
    };
    window.addEventListener(WORKSPACE_READ_READY_EVENT, ready);
    return () => {
      window.removeEventListener(WORKSPACE_READ_READY_EVENT, ready);
      if (idle !== undefined) window.cancelIdleCallback(idle);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, []);
}

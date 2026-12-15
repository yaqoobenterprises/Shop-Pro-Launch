import { useWorkspaceReadCache } from "../context/WorkspaceReadCache";
import { useEffect, useRef } from "react";
import { ledgerService, OFFLINE_SYNC_COMPLETE_EVENT } from "../services/ledgerService";
import { LOCAL_LEDGER_CHANGE_EVENT } from "../lib/ledgerRefresh";
/** Coalesce realtime, reconnect and foreground signals without resetting the active filters. */
export function useLedgerRefresh(refresh: () => Promise<unknown>, scope?: string) {
  const cache = useWorkspaceReadCache();
  const callback = useRef(refresh); callback.current = refresh;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let running = false, pending = false, active = true;
    const run = async () => {
      if (!active) return;
      if (running) { pending = true; return; }
      running = true;
      try { await callback.current(); } catch { /* page owns its visible error state */ }
      finally { running = false; if (pending && active) { pending = false; void run(); } }
    };
    const schedule = () => { cache?.invalidate(); clearTimeout(timer); timer = setTimeout(() => { void run(); }, 120); };
    const foreground = () => { if (document.visibilityState === "visible") schedule(); };
    let stop = ledgerService.subscribeToLiveTransactions(schedule);
    const reconnect = () => { stop(); stop = ledgerService.subscribeToLiveTransactions(schedule); schedule(); };
    window.addEventListener("shop-pro:cloud-session-ready", reconnect);
    window.addEventListener("online", schedule);
    window.addEventListener(OFFLINE_SYNC_COMPLETE_EVENT, schedule);
    window.addEventListener(LOCAL_LEDGER_CHANGE_EVENT, schedule);
    document.addEventListener("visibilitychange", foreground);
    return () => { active = false; clearTimeout(timer); stop(); window.removeEventListener("shop-pro:cloud-session-ready", reconnect); window.removeEventListener("online", schedule); window.removeEventListener(OFFLINE_SYNC_COMPLETE_EVENT, schedule); window.removeEventListener(LOCAL_LEDGER_CHANGE_EVENT, schedule); document.removeEventListener("visibilitychange", foreground); };
  }, [scope, cache]);
}

import { useWorkspaceReadCache } from "../context/WorkspaceReadCache";
import { useEffect, useRef } from "react";
import { OFFLINE_SYNC_COMPLETE_EVENT } from "../services/ledgerService";
import { hasSyncedLedgerChanges, LOCAL_LEDGER_CHANGE_EVENT } from "../lib/ledgerRefresh";
/** Reflect this device's writes. Navigation and explicit retries own all other reads. */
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
    const synced = (event: Event) => { if (hasSyncedLedgerChanges(event)) schedule(); };
    window.addEventListener(OFFLINE_SYNC_COMPLETE_EVENT, synced);
    window.addEventListener(LOCAL_LEDGER_CHANGE_EVENT, schedule);
    return () => { active = false; clearTimeout(timer); window.removeEventListener(OFFLINE_SYNC_COMPLETE_EVENT, synced); window.removeEventListener(LOCAL_LEDGER_CHANGE_EVENT, schedule); };
  }, [scope, cache]);
}

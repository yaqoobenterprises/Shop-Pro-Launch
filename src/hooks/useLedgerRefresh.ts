import { useWorkspaceReadCache, type WorkspaceReadCache } from "../context/WorkspaceReadCache";
import { useEffect, useRef } from "react";
import { WorkspaceRefreshCoordinator } from "../services/workspaceRefreshCoordinator";
const coordinators = new WeakMap<WorkspaceReadCache, WorkspaceRefreshCoordinator>();
const fallback = new WorkspaceRefreshCoordinator();
/** Coalesce realtime, reconnect and foreground signals without resetting the active filters. */
export function useLedgerRefresh(refresh: () => Promise<unknown>, scope?: string) {
  const cache = useWorkspaceReadCache();
  const callback = useRef(refresh); callback.current = refresh;
  useEffect(() => {
    let coordinator = cache ? coordinators.get(cache) : fallback;
    if (!coordinator) { coordinator = new WorkspaceRefreshCoordinator(); coordinators.set(cache!, coordinator); }
    return coordinator.subscribe(() => callback.current());
  }, [scope, cache]);
}

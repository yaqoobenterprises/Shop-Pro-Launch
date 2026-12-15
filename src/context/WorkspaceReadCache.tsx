import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { hasSyncedLedgerChanges, LOCAL_LEDGER_CHANGE_EVENT } from "../lib/ledgerRefresh";
import { OFFLINE_SYNC_COMPLETE_EVENT } from "../services/ledgerService";
type Snapshot = { value: unknown; time: number };
export const READ_CACHE_TTL = 5 * 60 * 1000;
/** Read-only, nonpersistent snapshots owned by one authenticated workspace. */
export class WorkspaceReadCache {
  private snapshots = new Map<string, Snapshot>();
  private pending = new Map<string, Promise<unknown>>();
  private generation = 0;
  get<T>(key: string): T | undefined {
    const entry = this.snapshots.get(key);
    return entry && Date.now() - entry.time < READ_CACHE_TTL ? entry.value as T : undefined;
  }
  fetch<T>(key: string, loader: () => Promise<T>): Promise<T> {
    const existing = this.pending.get(key);
    if (existing) return existing as Promise<T>;
    const generation = this.generation;
    const request = Promise.resolve().then(loader).then(value => {
      if (generation === this.generation) {
        this.snapshots.delete(key);
        this.snapshots.set(key, { value, time: Date.now() });
        if (this.snapshots.size > 32) this.snapshots.delete(this.snapshots.keys().next().value!);
      }
      return value;
    }).catch(error => {
      if (generation === this.generation) this.snapshots.delete(key);
      throw error;
    }).finally(() => { if (this.pending.get(key) === request) this.pending.delete(key); });
    this.pending.set(key, request);
    return request;
  }
  invalidate() { this.generation++; this.snapshots.clear(); this.pending.clear(); }
}
const Context = createContext<WorkspaceReadCache | null>(null);
export const useWorkspaceReadCache = () => useContext(Context);
export function readWorkspace<T>(cache: WorkspaceReadCache | null, key: string, loader: () => Promise<T>) {
  return cache ? cache.fetch(key, loader) : loader();
}
export function WorkspaceReadProvider({ children }: { children: ReactNode }) {
  const [cache] = useState(() => new WorkspaceReadCache());
  useEffect(() => {
    const invalidate = () => cache.invalidate();
    const synced = (event: Event) => { if (hasSyncedLedgerChanges(event)) invalidate(); };
    window.addEventListener(LOCAL_LEDGER_CHANGE_EVENT, invalidate, true);
    window.addEventListener(OFFLINE_SYNC_COMPLETE_EVENT, synced, true);
    return () => {
      window.removeEventListener(LOCAL_LEDGER_CHANGE_EVENT, invalidate, true);
      window.removeEventListener(OFFLINE_SYNC_COMPLETE_EVENT, synced, true);
      cache.invalidate();
    };
  }, [cache]);
  return <Context.Provider value={cache}>{children}</Context.Provider>;
}

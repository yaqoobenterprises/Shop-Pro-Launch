import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { getSecurityGeneration } from "../lib/security";
import { hasSyncedLedgerChanges, LOCAL_LEDGER_CHANGE_EVENT } from "../lib/ledgerRefresh";
import { OFFLINE_SYNC_COMPLETE_EVENT } from "../services/ledgerService";
type Snapshot = { value: unknown; time: number };
export const WORKSPACE_READ_READY_EVENT = "shop-pro:workspace-read-ready";
export const READ_CACHE_TTL = 5 * 60 * 1000;
/** Read-only, nonpersistent snapshots owned by one authenticated workspace. */
export class WorkspaceReadCache {
  private snapshots = new Map<string, Snapshot>();
  private pending = new Map<string, Promise<unknown>>();
  private pendingRevision = new Map<string, number>();
  private revision = 0;
  private generation = 0;
  private readonly securityGeneration = getSecurityGeneration();
  get<T>(key: string): T | undefined {
    if (this.securityGeneration !== getSecurityGeneration()) return undefined;
    const entry = this.snapshots.get(key);
    return entry && Date.now() - entry.time < READ_CACHE_TTL ? entry.value as T : undefined;
  }
  fetch<T>(key: string, loader: () => Promise<T>): Promise<T> {
    if (this.securityGeneration !== getSecurityGeneration()) return Promise.reject(new Error("The active workspace changed."));
    const existing = this.pending.get(key);
    if (existing) {
      if (this.pendingRevision.get(key) === this.revision) return existing as Promise<T>;
      // A mutation during an initial read needs a fresh read after it settles.
      return existing.catch(() => undefined).then(() => this.fetch(key, loader));
    }
    const generation = this.generation;
    const revision = this.revision;
    const request = Promise.resolve().then(loader).then(value => {
      if (generation === this.generation && this.securityGeneration === getSecurityGeneration()) {
        this.snapshots.delete(key);
        this.snapshots.set(key, { value, time: revision === this.revision ? Date.now() : 0 });
        if (this.snapshots.size > 32) this.snapshots.delete(this.snapshots.keys().next().value!);
        window.dispatchEvent(new Event(WORKSPACE_READ_READY_EVENT));
      }
      if (generation !== this.generation || this.securityGeneration !== getSecurityGeneration()) throw new Error("The active workspace changed.");
      return value;
    }).catch(error => {
      if (generation === this.generation) this.snapshots.delete(key);
      throw error;
    }).finally(() => { if (this.pending.get(key) === request) { this.pending.delete(key); this.pendingRevision.delete(key); } });
    this.pending.set(key, request);
    this.pendingRevision.set(key, revision);
    return request;
  }
  markStale() { this.revision++; for (const snapshot of this.snapshots.values()) snapshot.time = 0; }
  invalidate() { this.generation++; this.snapshots.clear(); this.pending.clear(); this.pendingRevision.clear(); this.presentation.clear(); }
  readonly presentation = new Map<string, unknown>();
}
const Context = createContext<WorkspaceReadCache | null>(null);
export const useWorkspaceReadCache = () => useContext(Context);
export function readWorkspace<T>(cache: WorkspaceReadCache | null, key: string, loader: () => Promise<T>) {
  return cache ? cache.fetch(key, loader) : loader();
}
export function WorkspaceReadProvider({ children }: { children: ReactNode }) {
  const [cache] = useState(() => new WorkspaceReadCache());
  useEffect(() => {
    const changed = () => cache.markStale();
    const synced = (event: Event) => { if (hasSyncedLedgerChanges(event)) changed(); };
    window.addEventListener(LOCAL_LEDGER_CHANGE_EVENT, changed, true);
    window.addEventListener(OFFLINE_SYNC_COMPLETE_EVENT, synced, true);
    return () => {
      window.removeEventListener(LOCAL_LEDGER_CHANGE_EVENT, changed, true);
      window.removeEventListener(OFFLINE_SYNC_COMPLETE_EVENT, synced, true);
      cache.invalidate();
    };
  }, [cache]);
  return <Context.Provider value={cache}>{children}</Context.Provider>;
}

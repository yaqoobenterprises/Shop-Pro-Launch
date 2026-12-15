import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { getSecurityGeneration } from "../lib/security";
type Snapshot = { value: unknown; time: number };
export const WORKSPACE_READ_READY_EVENT = "shop-pro:workspace-read-ready";
export const READ_CACHE_TTL = 5 * 60 * 1000;
/** Read-only, nonpersistent snapshots owned by one authenticated workspace. */
export class WorkspaceReadCache {
  private snapshots = new Map<string, Snapshot>();
  private pending = new Map<string, Promise<unknown>>();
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
    if (existing) return existing as Promise<T>;
    const generation = this.generation;
    const request = Promise.resolve().then(loader).then(value => {
      if (generation === this.generation && this.securityGeneration === getSecurityGeneration()) {
        this.snapshots.delete(key);
        this.snapshots.set(key, { value, time: Date.now() });
        if (this.snapshots.size > 32) this.snapshots.delete(this.snapshots.keys().next().value!);
        window.dispatchEvent(new Event(WORKSPACE_READ_READY_EVENT));
      }
      if (generation !== this.generation || this.securityGeneration !== getSecurityGeneration()) throw new Error("The active workspace changed.");
      return value;
    }).catch(error => {
      if (generation === this.generation) this.snapshots.delete(key);
      throw error;
    }).finally(() => { if (this.pending.get(key) === request) this.pending.delete(key); });
    this.pending.set(key, request);
    return request;
  }
  invalidate() { this.generation++; this.snapshots.clear(); this.pending.clear(); this.presentation.clear(); }
  readonly presentation = new Map<string, unknown>();
}
const Context = createContext<WorkspaceReadCache | null>(null);
export const useWorkspaceReadCache = () => useContext(Context);
export function readWorkspace<T>(cache: WorkspaceReadCache | null, key: string, loader: () => Promise<T>) {
  return cache ? cache.fetch(key, loader) : loader();
}
export function WorkspaceReadProvider({ children }: { children: ReactNode }) {
  const [cache] = useState(() => new WorkspaceReadCache());
  useEffect(() => () => { cache.invalidate(); cache.presentation.clear(); }, [cache]);
  return <Context.Provider value={cache}>{children}</Context.Provider>;
}

import { Atom } from "./observable";
import { inReview } from "./outbox";
import type { LocalState } from "./types";
export interface SyncStatus {
  /** "synced" only after the server answered and nothing waits. "waiting": online, but work is still only on this device. */
  state: "synced" | "syncing" | "waiting" | "offline";
  pending: number;
  rejected: number;
}
export class Status extends Atom<SyncStatus> {
  constructor() {
    super({ state: "offline", pending: 0, rejected: 0 });
  }
  update(local: LocalState, online: boolean, busy: boolean, reached: boolean) {
    const pending = local.outbox.filter(i => !inReview(i)).length;
    const value: SyncStatus = {
      state: !online ? "offline" : busy ? "syncing" : pending || !reached ? "waiting" : "synced",
      pending,
      rejected: local.outbox.length - pending,
    };
    if (JSON.stringify(value) !== JSON.stringify(this.getSnapshot())) this.set(value);
  }
}

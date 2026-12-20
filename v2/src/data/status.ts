import { Atom } from "./observable";
import type { LocalState } from "./types";
export interface SyncStatus {
  state: "synced" | "syncing" | "offline";
  pending: number;
  rejected: number;
}
export class Status extends Atom<SyncStatus> {
  constructor() {
    super({ state: "offline", pending: 0, rejected: 0 });
  }
  update(local: LocalState, online: boolean, busy: boolean) {
    const value: SyncStatus = {
      state: !online ? "offline" : busy ? "syncing" : "synced",
      pending: local.outbox.filter((i) => i.status !== "rejected").length,
      rejected: local.outbox.filter((i) => i.status === "rejected").length,
    };
    if (JSON.stringify(value) !== JSON.stringify(this.getSnapshot()))
      this.set(value);
  }
}

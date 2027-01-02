import { Atom } from "./observable";
import { inReview } from "./outbox";
import { object } from "../engine/validation";
import type { LocalState, OutboxItem } from "./types";
export interface SyncStatus {
  /** "synced" only after the server answered and nothing waits. "waiting": online, but work is still only on this device. */
  state: "synced" | "syncing" | "waiting" | "offline";
  pending: number;
  rejected: number;
  /** The change now on its way that the server may have to work out later entries for. */
  reworking?: string;
}
/** A new entry of today has nothing after it. */
function reworks(item: OutboxItem) {
  const { date } = object(item.args.p);
  return (
    ["update_entry", "delete_entry", "restore_entry"].includes(item.fn) ||
    (item.fn === "post_entry" && typeof date === "string" && date < item.created_at.slice(0, 10))
  );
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
    const sending = busy && local.outbox.find(i => i.status === "sending" && reworks(i));
    if (sending) value.reworking = sending.op_id;
    if (JSON.stringify(value) !== JSON.stringify(this.getSnapshot())) this.set(value);
  }
}

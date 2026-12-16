import { OFFLINE_SYNC_COMPLETE_EVENT } from "./ledgerService";
import { hasSyncedLedgerChanges, LOCAL_LEDGER_CHANGE_EVENT } from "../lib/ledgerRefresh";

/** Coalesce acknowledged mutations; foreground/reconnect never reload the open page. */
export class WorkspaceRefreshCoordinator {
  private readers = new Set<() => Promise<unknown>>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running = false;
  private changed = false;
  private epoch = 0;
  private schedule = (mutation = false) => {
    if (this.running) { this.changed ||= mutation; return; }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { void this.run(); }, 120);
  };
  private run = async () => {
    if (!this.readers.size) return;
    const epoch = this.epoch;
    this.running = true;
    this.changed = false;
    await Promise.allSettled([...this.readers].map(read => Promise.resolve().then(read)));
    if (epoch !== this.epoch) return;
    this.running = false;
    if (this.changed) this.schedule();
  };
  private mutation = () => this.schedule(true);
  private sync = (event: Event) => {
    if (hasSyncedLedgerChanges(event)) this.schedule(true);
  };
  subscribe(read: () => Promise<unknown>) {
    this.readers.add(read);
    if (this.readers.size === 1) {
      window.addEventListener(LOCAL_LEDGER_CHANGE_EVENT, this.mutation);
      window.addEventListener(OFFLINE_SYNC_COMPLETE_EVENT, this.sync);
    }
    return () => {
      this.readers.delete(read);
      if (this.readers.size) return;
      this.epoch++;
      this.running = false;
      this.changed = false;
      clearTimeout(this.timer);
      window.removeEventListener(LOCAL_LEDGER_CHANGE_EVENT, this.mutation);
      window.removeEventListener(OFFLINE_SYNC_COMPLETE_EVENT, this.sync);
    };
  }
}

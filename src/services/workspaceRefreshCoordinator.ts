import { ledgerService, OFFLINE_SYNC_COMPLETE_EVENT } from "./ledgerService";
import { LOCAL_LEDGER_CHANGE_EVENT } from "../lib/ledgerRefresh";

/** Soft signals during a read are covered. A real mutation needs a trailing read. */
export class WorkspaceRefreshCoordinator {
  private readers = new Set<() => Promise<unknown>>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running = false;
  private changed = false;
  private stop: (() => void) | undefined;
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
  private soft = () => this.schedule();
  private mutation = () => this.schedule(true);
  private sync = (event: Event) => {
    if ((event as CustomEvent<{ syncedCount?: number }>).detail?.syncedCount) this.schedule(true);
  };
  private foreground = () => { if (document.visibilityState === "visible") this.schedule(); };
  private reconnect = () => {
    this.stop?.();
    this.stop = ledgerService.subscribeToLiveTransactions(this.mutation);
    this.schedule();
  };
  subscribe(read: () => Promise<unknown>) {
    this.readers.add(read);
    if (this.readers.size === 1) {
      this.stop = ledgerService.subscribeToLiveTransactions(this.mutation);
      window.addEventListener("shop-pro:cloud-session-ready", this.reconnect);
      window.addEventListener("online", this.soft);
      window.addEventListener(LOCAL_LEDGER_CHANGE_EVENT, this.mutation);
      window.addEventListener(OFFLINE_SYNC_COMPLETE_EVENT, this.sync);
      document.addEventListener("visibilitychange", this.foreground);
    }
    return () => {
      this.readers.delete(read);
      if (this.readers.size) return;
      this.epoch++;
      this.running = false;
      this.changed = false;
      clearTimeout(this.timer);
      this.stop?.();
      window.removeEventListener("shop-pro:cloud-session-ready", this.reconnect);
      window.removeEventListener("online", this.soft);
      window.removeEventListener(LOCAL_LEDGER_CHANGE_EVENT, this.mutation);
      window.removeEventListener(OFFLINE_SYNC_COMPLETE_EVENT, this.sync);
      document.removeEventListener("visibilitychange", this.foreground);
    };
  }
}

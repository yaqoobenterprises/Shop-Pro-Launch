import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkspaceRefreshCoordinator } from "../src/services/workspaceRefreshCoordinator";
import { ledgerService, OFFLINE_SYNC_COMPLETE_EVENT } from "../src/services/ledgerService";
import { LOCAL_LEDGER_CHANGE_EVENT } from "../src/lib/ledgerRefresh";
vi.mock("../src/services/ledgerService", () => ({ OFFLINE_SYNC_COMPLETE_EVENT: "sync", ledgerService: { subscribeToLiveTransactions: vi.fn(() => vi.fn()) } }));
afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });
describe("workspace refresh lifecycle", () => {
  it("keeps all readers stable through 20 foreground returns and zero-change syncs", async () => {
    vi.useFakeTimers();
    const coordinator = new WorkspaceRefreshCoordinator();
    const a = vi.fn().mockResolvedValue(undefined), b = vi.fn().mockResolvedValue(undefined);
    const stopA = coordinator.subscribe(a), stopB = coordinator.subscribe(b);
    expect(ledgerService.subscribeToLiveTransactions).not.toHaveBeenCalled();
    for (let i = 0; i < 20; i++) {
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("online"));
      await vi.advanceTimersByTimeAsync(121);
      window.dispatchEvent(new CustomEvent(OFFLINE_SYNC_COMPLETE_EVENT, { detail: { syncedCount: 0, errors: [] } }));
      await vi.advanceTimersByTimeAsync(500);
    }
    expect(a).not.toHaveBeenCalled(); expect(b).not.toHaveBeenCalled();
    window.dispatchEvent(new Event(LOCAL_LEDGER_CHANGE_EVENT));
    await vi.advanceTimersByTimeAsync(121);
    expect(a).toHaveBeenCalledOnce(); expect(b).toHaveBeenCalledOnce();
    stopA(); stopB();
    window.dispatchEvent(new Event(LOCAL_LEDGER_CHANGE_EVENT));
    await vi.advanceTimersByTimeAsync(500);
    expect(a).toHaveBeenCalledOnce();
  });
  it("absorbs soft signals in flight, but re-reads once after a genuine mutation", async () => {
    vi.useFakeTimers();
    let finish!: () => void;
    const read = vi.fn().mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; })).mockResolvedValue(undefined);
    const coordinator = new WorkspaceRefreshCoordinator(), stop = coordinator.subscribe(read);
    window.dispatchEvent(new Event(LOCAL_LEDGER_CHANGE_EVENT)); await vi.advanceTimersByTimeAsync(121);
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new CustomEvent(OFFLINE_SYNC_COMPLETE_EVENT, { detail: { syncedCount: 1 } }));
    window.dispatchEvent(new Event(LOCAL_LEDGER_CHANGE_EVENT));
    expect(read).toHaveBeenCalledOnce();
    finish(); await vi.advanceTimersByTimeAsync(121);
    expect(read).toHaveBeenCalledTimes(2);
    stop();
  });
});

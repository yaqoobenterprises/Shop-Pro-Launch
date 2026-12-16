import { describe, expect, it, vi } from "vitest";
import { READ_CACHE_TTL, WorkspaceReadCache } from "../src/context/WorkspaceReadCache";
describe("scoped workspace cache", () => {
  it("deduplicates simultaneous reads and revalidates settled snapshots", async () => {
    const cache = new WorkspaceReadCache();
    const loader = vi.fn().mockResolvedValueOnce(1).mockResolvedValueOnce(2);
    const first = cache.fetch("accounts", loader);
    expect(cache.fetch("accounts", loader)).toBe(first);
    expect(await first).toBe(1);
    expect(cache.get("accounts")).toBe(1);
    expect(await cache.fetch("accounts", loader)).toBe(2);
  });
  it("isolates shops and filters", async () => {
    const a = new WorkspaceReadCache(), b = new WorkspaceReadCache();
    await a.fetch("date:2026-12-01", async () => 100);
    expect(b.get("date:2026-12-01")).toBeUndefined();
    expect(a.get("date:2026-12-02")).toBeUndefined();
  });
  it("waits for the old read and deduplicates a fresh read after a mutation", async () => {
    const cache = new WorkspaceReadCache();
    let resolve!: (n: number) => void;
    const old = cache.fetch("accounts", () => new Promise<number>(done => { resolve = done; }));
    await Promise.resolve();
    cache.markStale();
    const loader = vi.fn().mockResolvedValue(200);
    const fresh = cache.fetch("accounts", loader), same = cache.fetch("accounts", loader);
    expect(loader).not.toHaveBeenCalled();
    resolve(100);
    expect(await old).toBe(100);
    expect(await fresh).toBe(200); expect(await same).toBe(200);
    expect(loader).toHaveBeenCalledOnce();
    expect(cache.get("accounts")).toBe(200);
  });
  it("prevents invalidated requests from repopulating the cache", async () => {
    const cache = new WorkspaceReadCache();
    let resolve!: (n:number)=>void;
    const old = cache.fetch("accounts", () => new Promise<number>(r=>{resolve=r;}));
    await Promise.resolve();
    cache.invalidate();
    await cache.fetch("accounts", async () => 2);
    resolve(1); await expect(old).rejects.toThrow("workspace changed");
    expect(cache.get("accounts")).toBe(2);
  });
  it("does not cache a rejected read", async () => {
    const cache = new WorkspaceReadCache();
    await expect(cache.fetch("x", async () => {throw Error("Denied");})).rejects.toThrow("Denied");
    expect(cache.get("x")).toBeUndefined();
  });
});

describe("workspace snapshot eviction", () => {
  it("removes an older snapshot when a new read is denied", async () => {
    const cache = new WorkspaceReadCache();
    await cache.fetch("accounts", async () => 100);
    await expect(cache.fetch("accounts", async () => { throw Error("Access denied"); })).rejects.toThrow("Access denied");
    expect(cache.get("accounts")).toBeUndefined();
  });
});

describe("workspace snapshot expiration", () => {
  it("does not serve a snapshot beyond its bounded lifetime", async () => {
    vi.useFakeTimers();
    try {
      const cache = new WorkspaceReadCache();
      await cache.fetch("accounts", async () => 1);
      vi.advanceTimersByTime(READ_CACHE_TTL);
      expect(cache.get("accounts")).toBeUndefined();
    } finally { vi.useRealTimers(); }
  });
});

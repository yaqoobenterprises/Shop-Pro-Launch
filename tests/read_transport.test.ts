import { afterEach, describe, expect, it, vi } from "vitest";
import { createReadFetch, READ_DEADLINE_MS } from "../src/lib/readTransport";
const rpc = "https://example.supabase.co/rest/v1/rpc/cashbook_read_report";
afterEach(() => vi.useRealTimers());
describe("bounded read transport", () => {
  it("retries a transient report failure once after 500ms, retaining the request", async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn().mockResolvedValueOnce(new Response("busy", { status: 503 }))
      .mockResolvedValueOnce(new Response('{"total":123}'));
    const result = createReadFetch(fetcher)(rpc, { method: "POST", body: "{}" });
    await vi.advanceTimersByTimeAsync(499);
    expect(fetcher).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(await (await result).json()).toEqual({ total: 123 });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[1][1]).toMatchObject({ method: "POST", body: "{}" });
  });
  it.each([400, 401, 403, 409, 422])("never retries HTTP %s or response validation", async status => {
    const fetcher = vi.fn().mockResolvedValue(new Response("invalid", { status }));
    expect((await createReadFetch(fetcher)(rpc, { method: "POST" })).status).toBe(status);
    expect(fetcher).toHaveBeenCalledOnce();
  });
  it("never applies read retry or timeout to financial writes or auth refresh", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response("busy", { status: 503 }));
    const readFetch = createReadFetch(fetcher);
    await readFetch(rpc.replace("cashbook_read_report", "cashbook_post_entry"), { method: "POST" });
    await readFetch("https://example.supabase.co/rest/v1/transactions", { method: "PATCH" });
    await readFetch("https://example.supabase.co/auth/v1/token", { method: "POST" });
    expect(fetcher).toHaveBeenCalledTimes(3);
    for (const [, init] of fetcher.mock.calls) expect(init.signal).toBeUndefined();
  });
  it("cancels a stalled read at the deadline without launching another attempt", async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn((_input, init) => new Promise<Response>((_resolve, reject) => {
      init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true });
    }));
    const result = createReadFetch(fetcher)(rpc, { method: "POST" });
    const assertion = expect(result).rejects.toThrow("Read deadline exceeded");
    await vi.advanceTimersByTimeAsync(READ_DEADLINE_MS);
    await assertion;
    expect(fetcher).toHaveBeenCalledOnce();
  });
  it("cancels the pending retry when the caller leaves", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const fetcher = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const result = createReadFetch(fetcher)(rpc, { method: "POST", signal: controller.signal });
    const assertion = expect(result).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(100);
    controller.abort();
    await assertion;
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetcher).toHaveBeenCalledOnce();
  });
});

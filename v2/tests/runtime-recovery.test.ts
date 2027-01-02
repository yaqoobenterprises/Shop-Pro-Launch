import { expect, it, vi } from "vitest";
import type { Session } from "@supabase/supabase-js";
import { Atom } from "../src/data/observable";
import type { Auth } from "../src/data/auth";
import { DataRuntime } from "../src/data/runtime";
it("a newer user starts cloud activation without waiting for an older user's refresh", async () => {
  vi.stubGlobal("requestAnimationFrame", () => 1);
  const older = crypto.randomUUID(),
    newer = crypto.randomUUID();
  const session$ = new Atom<Session | null>({ user: { id: older } } as Session);
  let finish!: (allowed: boolean) => void;
  const refresh = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise<boolean>(r => {
          finish = r;
        }),
    )
    .mockResolvedValue(true);
  const from = vi.fn(() => ({
    select: () => ({ eq: () => ({ eq: async () => ({ data: [], error: null }) }) }),
  }));
  const auth = {
    session$,
    ready: Promise.resolve(),
    refresh,
    state$: new Atom({ starting: false, mfa: false, ended: false, offline: false }),
    client: { from },
  } as unknown as Auth;
  vi.stubGlobal("navigator", { onLine: true });
  const runtime = new DataRuntime(auth, { getItem: () => null, setItem() {} });
  try {
    await vi.waitFor(() => expect(runtime.workspace$.getSnapshot().orgs?.userId).toBe(older));
    const previous = runtime.refresh();
    session$.set({ user: { id: newer } } as Session);
    await vi.waitFor(() => expect(runtime.workspace$.getSnapshot().orgs?.userId).toBe(newer));
    const current = runtime.refresh();
    expect(current).not.toBe(previous);
    await current;
    expect(from).toHaveBeenCalledOnce();
    expect(runtime.phase$.getSnapshot()).toBe("no-business");
    finish(false);
    await previous;
    expect(runtime.workspace$.getSnapshot().orgs?.userId).toBe(newer);
    expect(runtime.phase$.getSnapshot()).toBe("no-business");
  } finally {
    runtime.dispose();
    vi.unstubAllGlobals();
  }
});

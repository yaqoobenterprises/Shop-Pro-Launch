// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, expect, it, vi } from "vitest";
import { createClient, type Session } from "@supabase/supabase-js";
import { Auth, sessionEnded } from "../src/data/auth";
import { readStoredSession } from "../src/data/supabase";
import { authMessage } from "../src/app/auth-errors";
import { guard } from "../src/app/App";
import { Router, safeNext } from "../src/app/router";
import { deleteLocalStores, openLocalStore, pendingLocalWork } from "../src/data/store";
afterEach(() => {
  vi.restoreAllMocks();
});
const stored = (): Session => ({
  access_token: `header.${btoa(JSON.stringify({ exp: 1, aal: "aal1" }))}.synthetic`,
  refresh_token: "synthetic-refresh",
  token_type: "bearer",
  expires_at: 1,
  expires_in: 3600,
  user: {
    id: crypto.randomUUID(),
    aud: "authenticated",
    email: "owner@example.test",
    app_metadata: {},
    user_metadata: { name: "Owner" },
    created_at: "2020-01-01T00:00:00Z",
  },
});
it.each(["network", "invalid_grant", "refresh_token_not_found"])(
  "real supabase-js expired stored session: %s",
  async failure => {
    const session = stored(),
      key = `sdk-test-${crypto.randomUUID()}`,
      cache = new Map([[key, JSON.stringify(session)]]);
    const storage = {
      getItem: (k: string) => cache.get(k) ?? null,
      setItem: (k: string, v: string) => {
        cache.set(k, v);
      },
      removeItem: (k: string) => {
        cache.delete(k);
      },
    };
    const fetch = vi.fn(async () => {
      if (failure === "network") throw new TypeError("Network request failed");
      return new Response(JSON.stringify({ error_code: failure, msg: "Refresh token is no longer valid" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    });
    const client = createClient("https://session-test.invalid", "synthetic-public-key", {
      auth: {
        storage,
        storageKey: key,
        autoRefreshToken: false,
        skipAutoInitialize: true,
        detectSessionInUrl: false,
      },
      global: { fetch },
    });
    const auth = new Auth(client, readStoredSession(storage, key));
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await auth.ready;
      expect(auth.session$.getSnapshot()?.user.id).toBe(session.user.id);
      expect(fetch).not.toHaveBeenCalled();
      expect(await auth.refresh()).toBe(false);
      expect(fetch).toHaveBeenCalled();
      if (failure === "network") {
        expect(auth.session$.getSnapshot()?.user.id).toBe(session.user.id);
        expect(auth.state$.getSnapshot()).toMatchObject({ offline: true, ended: false });
        expect(cache.has(key)).toBe(true);
      } else {
        expect(auth.session$.getSnapshot()).toBeNull();
        expect(auth.state$.getSnapshot().ended).toBe(true);
        expect(sessionEnded).toBe("Your session ended. Sign in again.");
        expect(cache.has(key)).toBe(false);
      }
      expect(JSON.stringify(logged.mock.calls)).not.toContain(session.refresh_token);
    } finally {
      auth.dispose();
      await client.auth.stopAutoRefresh();
    }
  },
  60000,
);
it.each([
  ["invalid_credentials", "Email or password is wrong"],
  ["user_already_exists", "An account with this email already exists"],
  ["weak_password", "Use at least 8 characters"],
  ["over_request_rate_limit", "Too many tries. Wait a minute and try again"],
  ["over_email_send_rate_limit", "Too many tries. Wait a minute and try again"],
  ["mfa_verification_failed", "That code didn't work. Try the newest code"],
  ["otp_expired", "That code didn't work. Try the newest code"],
  ["network", "No internet. Check the connection and try again"],
])("auth error %s has exact task copy", (code, message) =>
  expect(authMessage({ code, retryable: true })).toBe(message),
);
it("uses only short plain server copy and maps code/network failures", () => {
  expect(authMessage({ message: "Please try again later" })).toBe("Please try again later");
  for (const message of [
    "SQL exception in private.function",
    "x".repeat(121),
    "https://bad.invalid/token",
    "constraint failure",
  ])
    expect(authMessage({ message })).toBe("Something went wrong. Try again");
  expect(authMessage(new TypeError("Failed to fetch"))).toBe(
    "No internet. Check the connection and try again",
  );
  expect(authMessage({ code: "validation_failed" }, true)).toBe("That code didn't work. Try the newest code");
});
it("guards preserve next, refuse external paths, require MFA/business and retain recovery routes", () => {
  const redirected = guard("/journal", "", "signed-out", false)!;
  expect(redirected.split("?")[0]).toBe("/sign-in");
  expect(new URL(redirected, location.origin).searchParams.get("next")).toBe("/journal");
  expect(guard("/sign-in", "?next=/journal", "ready", true)).toBe("/journal");
  for (const next of ["//evil.com", "https://evil.com", "/\\evil.com", "javascript:alert(1)"]) {
    expect(safeNext(next)).toBe("/overview");
    expect(guard("/sign-in", `?next=${encodeURIComponent(next)}`, "ready", true)).toBe("/overview");
  }
  expect(guard("/journal", "", "mfa", true)).toMatch(/^\/mfa\?next=/);
  expect(guard("/journal", "", "no-business", true)).toBe("/setup");
  expect(guard("/reset", "", "ready", true)).toBeNull();
  expect(guard("/missing", "", "ready", true)).toBeNull();
  expect(guard("/", "", "ready", true)).toBe("/overview");
});
it("Back/Forward restore each entry's query and scroll; new navigation starts at top", async () => {
  history.replaceState(null, "", "/people?search=Ali");
  Object.defineProperty(window, "scrollY", { configurable: true, writable: true, value: 0 });
  const scroll = vi.spyOn(window, "scrollTo").mockImplementation((x, y) => {
    Object.defineProperty(window, "scrollY", { configurable: true, writable: true, value: y });
  });
  const router = new Router();
  try {
    Object.defineProperty(window, "scrollY", { configurable: true, writable: true, value: 360 });
    window.dispatchEvent(new Event("scroll"));
    router.navigate("/people?search=Sara");
    router.restore();
    expect(scroll).toHaveBeenLastCalledWith(0, 0);
    history.back();
    await vi.waitFor(() => expect(router.getSnapshot().search).toBe("?search=Ali"));
    router.restore();
    expect(scroll).toHaveBeenLastCalledWith(0, 360);
    history.forward();
    await vi.waitFor(() => expect(router.getSnapshot().search).toBe("?search=Sara"));
    router.restore();
    expect(scroll).toHaveBeenLastCalledWith(0, 0);
  } finally {
    router.dispose();
  }
});
it("deletes all and only one user's books, closes open handles, and refuses pending work", async () => {
  const a = crypto.randomUUID(),
    b = crypto.randomUUID();
  const one = await openLocalStore(a, "one"),
    two = await openLocalStore(a, "two"),
    other = await openLocalStore(b, "one");
  const otherDevice = other.getSnapshot().meta.deviceId;
  await one.update(s => {
    s.outbox.push({
      op_id: crypto.randomUUID(),
      fn: "post_entry",
      args: {},
      created_at: new Date().toISOString(),
      status: "queued",
      attempts: 0,
    });
  });
  expect(await pendingLocalWork(a)).toBe(1);
  await expect(deleteLocalStores(a)).rejects.toMatchObject({ code: "pending" });
  expect((await indexedDB.databases()).some(d => d.name === one.name)).toBe(true);
  await one.update(s => {
    s.outbox = [];
  });
  await deleteLocalStores(a);
  const names = (await indexedDB.databases()).map(d => d.name);
  expect(names).not.toContain(one.name);
  expect(names).not.toContain(two.name);
  expect(names).toContain(other.name);
  expect(other.getSnapshot().meta.deviceId).toBe(otherDevice);
  other.close();
  await deleteLocalStores(b);
});

it("production Auth factory opens remembered books without constructing the SDK or fetching before first paint", async () => {
  vi.resetModules();
  const session = stored(),
    key = "sb-boot-test-auth-token";
  localStorage.setItem(key, JSON.stringify(session));
  const fetch = vi.fn(async () => {
    throw new TypeError("Network unavailable");
  });
  vi.stubGlobal("fetch", fetch);
  Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
  const { Auth } = await import("../src/data/auth");
  const { getSupabase } = await import("../src/data/supabase");
  const { DataRuntime } = await import("../src/data/runtime");
  const data = (await import("../src/dev/shell-fixture.json")).default;
  const store = await openLocalStore(session.user.id, data.organization.id);
  await store.update(s => {
    s.organizations = [data.organization];
    s.accounts = data.accounts as typeof s.accounts;
    s.meta.synced_at = new Date().toISOString();
  });
  store.close();
  const auth = new Auth(
      getSupabase({ url: "https://boot-test.invalid", key: "synthetic-public-key" }),
      readStoredSession(localStorage, key),
    ),
    runtime = new DataRuntime(auth, { getItem: () => data.organization.id, setItem() {} });
  try {
    await vi.waitFor(() =>
      expect(runtime.workspace$.getSnapshot().book?.getSnapshot()?.organization.name).toBe(
        "Raza General Store",
      ),
    );
    await new Promise(resolve => setTimeout(resolve, 30));
    expect(fetch).not.toHaveBeenCalled();
    expect(runtime.phase$.getSnapshot()).toBe("ready");
  } finally {
    runtime.dispose();
    auth.dispose();
    localStorage.removeItem(key);
    await deleteLocalStores(session.user.id);
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  }
});

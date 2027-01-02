// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { Atom } from "../src/data/observable";
import { useSelected } from "../src/data/hooks";
import { Auth } from "../src/data/auth";
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
it("selectors preserve references and do not re-render for unrelated changes", () => {
  const selected = { name: "Selected" },
    source = new Atom({ selected, other: 0 });
  let renders = 0;
  const hook = renderHook(() => {
    renders++;
    return useSelected(source, value => value.selected);
  });
  expect(hook.result.current).toBe(selected);
  act(() => source.set({ selected, other: 1 }));
  expect(renders).toBe(1);
  const next = { name: "Changed" };
  act(() => source.set({ selected: next, other: 1 }));
  expect(renders).toBe(2);
  expect(hook.result.current).toBe(next);
});
it("selector replacements produce a new selection once and stay cached", () => {
  const source = new Atom({ a: 1, b: 2 });
  const hook = renderHook(({ field }: { field: "a" | "b" }) => useSelected(source, value => [value[field]]), {
    initialProps: { field: "a" },
  });
  expect(hook.result.current).toEqual([1]);
  hook.rerender({ field: "b" });
  expect(hook.result.current).toEqual([2]);
});
it("auth restores a session without overwriting newer events and exposes TOTP verification", async () => {
  let changed!: (_event: string, session: Session | null) => void,
    restore!: (r: { data: { session: Session | null }; error: null }) => void;
  const session = {
    user: { id: "user-a" },
    access_token: "synthetic-session",
    refresh_token: "synthetic-refresh",
  } as Session;
  const unsubscribe = vi.fn();
  let level = "aal1";
  const fake = {
    auth: {
      onAuthStateChange: vi.fn(cb => {
        changed = cb;
        return { data: { subscription: { unsubscribe } } };
      }),
      getSession: vi.fn(
        () =>
          new Promise(r => {
            restore = r;
          }),
      ),
      signUp: vi.fn(async () => ({
        data: { user: session.user, session: null },
        error: null,
      })),
      signInWithPassword: vi.fn(async () => {
        changed("SIGNED_IN", session);
        return { data: { session, user: session.user }, error: null };
      }),
      signOut: vi.fn(async () => {
        changed("SIGNED_OUT", null);
        return { error: null };
      }),
      mfa: {
        enroll: vi.fn(async () => ({
          data: {
            id: "factor",
            totp: { qr_code: "qr", secret: "synthetic-totp", uri: "uri" },
          },
          error: null,
        })),
        challengeAndVerify: vi.fn(async () => {
          level = "aal2";
          return { data: {}, error: null };
        }),
        getAuthenticatorAssuranceLevel: vi.fn(async () => ({
          data: { currentLevel: level, nextLevel: "aal2" },
          error: null,
        })),
      },
    },
  };
  const auth = new Auth(fake as unknown as SupabaseClient);
  await auth.signUp("owner@example.invalid", "Synthetic-pass-1");
  await auth.signIn("owner@example.invalid", "Synthetic-pass-1");
  restore({ data: { session: null }, error: null });
  await auth.ready;
  expect(auth.session$.getSnapshot()).toBe(session);
  expect(await auth.needsMfa()).toBe(true);
  expect(await auth.enrollTotp()).toEqual({
    id: "factor",
    qr: "qr",
    secret: "synthetic-totp",
    uri: "uri",
  });
  await auth.verifyTotp("factor", "123456");
  expect(await auth.needsMfa()).toBe(false);
  expect(fake.auth.mfa.challengeAndVerify).toHaveBeenCalledWith({
    factorId: "factor",
    code: "123456",
  });
  await auth.signOut();
  expect(auth.session$.getSnapshot()).toBeNull();
  auth.dispose();
  expect(unsubscribe).toHaveBeenCalledOnce();
});

it.each(["restore", "refresh"])("late %s failure cannot end a newer user's session", async mode => {
  const older = { user: { id: "older" } } as Session,
    newer = { user: { id: "newer" } } as Session;
  let changed!: (event: string, session: Session | null) => void;
  let resolve!: (result: unknown) => void;
  const client = {
    auth: {
      onAuthStateChange: (cb: typeof changed) => {
        changed = cb;
        return { data: { subscription: { unsubscribe() {} } } };
      },
      getSession: () =>
        new Promise(r => {
          resolve = r;
        }),
      signInWithPassword: async () => {
        changed("SIGNED_IN", newer);
        return { data: { session: newer }, error: null };
      },
    },
  } as unknown as SupabaseClient;
  const auth = new Auth(client, mode === "refresh" ? older : null);
  const running = mode === "refresh" ? auth.refresh() : auth.ready;
  await auth.signIn("newer@example.test", "Synthetic-pass-1");
  resolve({ data: { session: null }, error: { code: "invalid_grant", status: 400 } });
  await running;
  expect(auth.session$.getSnapshot()?.user.id).toBe("newer");
  expect(auth.state$.getSnapshot().ended).toBe(false);
  auth.dispose();
});

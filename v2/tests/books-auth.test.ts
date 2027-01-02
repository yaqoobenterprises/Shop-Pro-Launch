import { afterEach, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { changePassword, unenrollTotp } from "../src/data/auth-security";
const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.create }));
afterEach(() => {
  vi.resetAllMocks();
});
const result = (error: unknown = null) => Promise.resolve({ error });
function setup() {
  const user = { id: "owner", email: "owner@example.test" };
  const auth = {
    getSession: vi.fn(async () => ({ data: { session: { user } }, error: null })),
    updateUser: vi.fn(() => result()),
    mfa: { challengeAndVerify: vi.fn(() => result()), unenroll: vi.fn(() => result()) },
  };
  const verifier = {
    auth: {
      signInWithPassword: vi.fn(async () => ({ data: { user }, error: null as unknown })),
      signOut: vi.fn(() => result()),
    },
  };
  mocks.create.mockReturnValue(verifier);
  return { auth, verifier, client: { auth } as unknown as SupabaseClient };
}
it("removing TOTP verifies the current code before unenrollment", async () => {
  const s = setup();
  await unenrollTotp(s.client, "factor", "123456");
  expect(s.auth.mfa.challengeAndVerify).toHaveBeenCalledWith({ factorId: "factor", code: "123456" });
  expect(s.auth.mfa.unenroll).toHaveBeenCalledWith({ factorId: "factor" });
  expect(s.auth.mfa.challengeAndVerify.mock.invocationCallOrder[0]).toBeLessThan(
    s.auth.mfa.unenroll.mock.invocationCallOrder[0]!,
  );
});
it("an invalid code never removes the factor, and removal errors propagate", async () => {
  const s = setup();
  s.auth.mfa.challengeAndVerify.mockResolvedValueOnce({
    error: { code: "mfa_verification_failed", message: "Use the newest code" },
  });
  await expect(unenrollTotp(s.client, "factor", "000000")).rejects.toMatchObject({
    code: "mfa_verification_failed",
  });
  expect(s.auth.mfa.unenroll).not.toHaveBeenCalled();
  s.auth.mfa.unenroll.mockResolvedValueOnce({ error: { message: "Could not remove" } });
  await expect(unenrollTotp(s.client, "factor", "123456")).rejects.toThrow("Could not remove");
});
it("password change verifies independently and preserves the main MFA session", async () => {
  const s = setup();
  await changePassword(s.client, "old-password", "new-password");
  expect(mocks.create.mock.calls[0]![2]).toEqual({
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  expect(s.verifier.auth.signInWithPassword).toHaveBeenCalledWith({
    email: "owner@example.test",
    password: "old-password",
  });
  expect(s.verifier.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  expect(s.auth.updateUser).toHaveBeenCalledWith({
    current_password: "old-password",
    password: "new-password",
  });
});
it("missing/short/wrong passwords and a changed identity never update the user", async () => {
  const s = setup();
  await expect(changePassword(s.client, "", "new-password")).rejects.toThrow("Enter your current password");
  await expect(changePassword(s.client, "old-password", "short")).rejects.toThrow(
    "Use at least 8 characters",
  );
  s.verifier.auth.signInWithPassword.mockResolvedValueOnce({
    data: { user: { id: "owner", email: "owner@example.test" } },
    error: { code: "invalid_credentials", message: "Wrong password" },
  });
  await expect(changePassword(s.client, "wrong", "new-password")).rejects.toThrow("Wrong password");
  s.auth.getSession
    .mockResolvedValueOnce({
      data: { session: { user: { id: "owner", email: "owner@example.test" } } },
      error: null,
    })
    .mockResolvedValueOnce({
      data: { session: { user: { id: "other", email: "other@example.test" } } },
      error: null,
    });
  await expect(changePassword(s.client, "old-password", "new-password")).rejects.toThrow("Sign in again");
  expect(s.auth.updateUser).not.toHaveBeenCalled();
  expect(s.verifier.auth.signOut).toHaveBeenCalled();
});
it("password update service errors propagate", async () => {
  const s = setup();
  s.auth.updateUser.mockResolvedValueOnce({ error: { message: "Try again later" } });
  await expect(changePassword(s.client, "old-password", "new-password")).rejects.toThrow("Try again later");
});

// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import type { Session } from "@supabase/supabase-js";
import { createShellRuntime } from "../src/dev/shell-runtime";
import { App } from "../src/app/App";
import { Router } from "../src/app/router";
import { RouteBoundary } from "../src/app/RouteBoundary";
import { syncLabel } from "../src/app/SyncIndicator";
import type { DataRuntime } from "../src/data/runtime";
import { openLocalStore } from "../src/data/store";
import fixture from "../src/dev/shell-fixture.json";
const dispose: (() => void)[] = [];
beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  });
  HTMLElement.prototype.scrollIntoView = vi.fn();
});
afterEach(async () => {
  cleanup();
  for (const fn of dispose.splice(0).reverse()) fn();
  const dbs = await indexedDB.databases();
  for (const d of dbs)
    if (d.name?.startsWith(`shop-pro-v2:${fixture.userId}:`))
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.deleteDatabase(d.name!);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
});
async function runtime(screenName = "overview") {
  history.replaceState(null, "", `/dev/shell?screen=${screenName}`);
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const result = await createShellRuntime();
  dispose.push(() => {
    result.dispose();
    result.auth.dispose();
  });
  return result;
}
function mount(value: DataRuntime) {
  const router = new Router();
  dispose.push(() => router.dispose());
  render(<App runtime={value} router={router} />);
  return router;
}
async function fill(label: string, text: string) {
  const el = screen.getByLabelText(label);
  await userEvent.clear(el);
  await userEvent.type(el, text);
}
const fieldValue = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;
it("cached offline reload paints local business with zero network before paint and no skeleton", async () => {
  Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
  const raf = vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 1);
  const r = await runtime();
  const list = vi.spyOn(r.auth.client, "from"),
    rpc = vi.spyOn(r.auth.client, "rpc"),
    auth = vi.spyOn(r.auth.client.auth, "getSession");
  mount(r);
  await screen.findAllByText("Raza General Store");
  expect(screen.getByRole("heading", { name: "Overview" })).toBeTruthy();
  expect(screen.queryByLabelText("Loading your books")).toBeNull();
  expect(list).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
  expect(auth).not.toHaveBeenCalled();
  expect(raf).toHaveBeenCalled();
  expect(r.phase$.getSnapshot()).toBe("ready");
});
it("first sync uses synced_at, not a positive cursor; delayed skeletons finish only with the full pull", async () => {
  vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 1);
  const r = await runtime("first-sync");
  mount(r);
  await waitFor(() => expect(r.workspace$.getSnapshot().store).not.toBeNull());
  const store = r.workspace$.getSnapshot().store!;
  expect(store.getSnapshot().meta.cursor).toBe(999);
  expect(store.getSnapshot().meta.synced_at).toBeUndefined();
  expect(r.phase$.getSnapshot()).toBe("first-sync");
  await screen.findByLabelText("Loading your books");
  const skeleton = screen.getByLabelText("Loading your books");
  // The skeleton appears after its 150 ms delay; a busy CI runner needs more than waitFor's default 1 s.
  await waitFor(() => expect(skeleton.style.visibility).toBe("visible"), { timeout: 5000 });
  await act(async () => {
    await store.update(s => {
      s.meta.synced_at = new Date().toISOString();
    });
  });
  expect(r.phase$.getSnapshot()).toBe("ready");
  expect(screen.queryByLabelText("Loading your books")).toBeNull();
});
it("first ever offline open shows one calm message and recovers automatically on online", async () => {
  Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
  const r = await runtime("offline-first-open");
  mount(r);
  await screen.findByText("Connect to the internet to open your books on this device for the first time");
  expect(screen.getByRole("navigation", { name: "Main navigation" })).toBeTruthy();
  await act(async () => {
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
    window.dispatchEvent(new Event("online"));
  });
  await waitFor(() => expect(r.phase$.getSnapshot()).toBe("ready"));
  await screen.findAllByText("Raza General Store");
});
it("sign-in keeps the protected destination and definitive logout shows its message", async () => {
  const r = await runtime();
  await waitFor(() => expect(r.workspace$.getSnapshot().store).not.toBeNull());
  await r.auth.signOut();
  history.replaceState(null, "", "/journal");
  mount(r);
  await screen.findByRole("heading", { name: "Sign in" });
  expect(new URL(location.href).searchParams.get("next")).toBe("/journal");
  expect(screen.getByText("Your session ended. Sign in again.")).toBeTruthy();
  await fill("Email", "ali@example.test");
  await fill("Password", "Synthetic-pass-1");
  await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
  await screen.findByRole("heading", { name: "Journal" });
  await waitFor(() => expect(r.phase$.getSnapshot()).toBe("ready"));
});
it.each([
  "invalid_credentials",
  "user_already_exists",
  "weak_password",
  "over_request_rate_limit",
  "over_email_send_rate_limit",
  "network",
])("auth form renders %s and retains typed values", async code => {
  const r = await runtime("sign-in");
  vi.spyOn(r.auth.client.auth, "signInWithPassword").mockResolvedValue({
    data: { user: null, session: null },
    error: Object.assign(new Error("Server message"), { code, status: code.includes("limit") ? 429 : 400 }),
  } as never);
  mount(r);
  await screen.findByRole("heading", { name: "Sign in" });
  await fill("Email", "typed@example.test");
  await fill("Password", "Retained-pass-1");
  await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
  const expected: Record<string, string> = {
    invalid_credentials: "Email or password is wrong",
    user_already_exists: "An account with this email already exists",
    weak_password: "Use at least 8 characters",
    over_request_rate_limit: "Too many tries. Wait a minute and try again",
    over_email_send_rate_limit: "Too many tries. Wait a minute and try again",
    network: "No internet. Check the connection and try again",
  };
  await screen.findByText(expected[code]!);
  expect(fieldValue("Email")).toBe("typed@example.test");
  expect(fieldValue("Password")).toBe("Retained-pass-1");
  if (code === "user_already_exists") expect(screen.getByRole("link", { name: "Sign in" })).toBeTruthy();
});
it.each([true, false])(
  "signup session=%s stores name metadata and chooses setup/verify",
  async withSession => {
    const r = await runtime("sign-up");
    const session = {
      access_token: "synthetic",
      refresh_token: "synthetic",
      expires_at: 4102444800,
      expires_in: 3600,
      token_type: "bearer",
      user: {
        id: fixture.userId,
        email: "new@example.test",
        aud: "authenticated",
        app_metadata: {},
        created_at: "2020-01-01T00:00:00Z",
        user_metadata: { name: "New owner" },
      },
    } as Session;
    const signup = vi.spyOn(r.auth.client.auth, "signUp").mockImplementation(async () => {
      if (withSession)
        vi.spyOn(r.auth.client.auth, "getSession").mockResolvedValue({ data: { session }, error: null });
      return { data: { user: session.user, session: withSession ? session : null }, error: null };
    });
    mount(r);
    await screen.findByRole("heading", { name: "Create account" });
    await fill("Name", "New owner");
    await fill("Email", "new@example.test");
    await fill("Password", "Synthetic-pass-1");
    await userEvent.click(screen.getByRole("button", { name: "Create account" }));
    await screen.findByRole("heading", { name: withSession ? "Set up your business" : "Verify email" });
    expect(signup).toHaveBeenCalledWith({
      email: "new@example.test",
      password: "Synthetic-pass-1",
      options: { data: { name: "New owner" } },
    });
    if (withSession) expect(fieldValue("Your name")).toBe("New owner");
  },
);
it("verified-factor aal1 guard, wrong MFA code and correct code", async () => {
  const r = await runtime("mfa");
  history.replaceState(null, "", "/journal");
  mount(r);
  await screen.findByText("Enter the 6-digit code from your authenticator app");
  await fill("6-digit code", "000000");
  await screen.findByText("That code didn't work. Try the newest code");
  expect(fieldValue("6-digit code")).toBe("000000");
  await fill("6-digit code", "123456");
  // A new user's verified session goes through setup before opening books.
  await screen.findByRole("heading", { name: "Set up your business" });
  expect(r.auth.state$.getSnapshot().mfa).toBe(false);
});
it.each(["overview", "rejected"])(
  "sign out from %s confirms only pending work; removal is separately guarded",
  async mode => {
    const r = await runtime(mode);
    mount(r);
    await screen.findAllByText("Raza General Store");
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Account menu" })[0]!);
    await user.click(screen.getByRole("menuitem", { name: "Remove books from this computer…" }));
    const remove = (await screen.findByRole("button", { name: "Remove and sign out" })) as HTMLButtonElement;
    expect(remove.disabled).toBe(mode === "rejected");
    expect(screen.queryByRole("checkbox")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(screen.getAllByRole("button", { name: "Account menu" })[0]!);
    await user.click(screen.getByRole("menuitem", { name: "Sign out" }));
    if (mode === "rejected") {
      await screen.findByRole("dialog", { name: "Sign out?" });
      expect(
        screen.getByText(
          "2 entries haven't been sent yet. They stay on this computer and send when you sign in again.",
        ),
      ).toBeTruthy();
      expect(screen.queryByRole("checkbox")).toBeNull();
      await user.click(screen.getByRole("button", { name: "Sign out" }));
    }
    await screen.findByRole("heading", { name: "Sign in" });
    expect(r.auth.session$.getSnapshot()).toBeNull();
  },
);
it("confirmed device removal signs out and deletes the user's stores", async () => {
  const r = await runtime();
  mount(r);
  await screen.findAllByText("Raza General Store");
  await userEvent.click(screen.getAllByRole("button", { name: "Account menu" })[0]!);
  await userEvent.click(screen.getByRole("menuitem", { name: "Remove books from this computer…" }));
  await userEvent.click(await screen.findByRole("button", { name: "Remove and sign out" }));
  await screen.findByRole("heading", { name: "Sign in" });
  await waitFor(async () =>
    expect(
      (await indexedDB.databases()).some(d => d.name?.startsWith(`shop-pro-v2:${fixture.userId}:`)),
    ).toBe(false),
  );
});
it("shortcuts ignore inputs and modals; Ctrl K navigates; unknown route is inside the shell", async () => {
  const r = await runtime();
  const router = mount(r);
  await screen.findAllByText("Raza General Store");
  const input = document.createElement("input");
  document.body.append(input);
  input.focus();
  fireEvent.keyDown(input, { key: "n" });
  fireEvent.keyDown(input, { key: "k", ctrlKey: true });
  expect(router.getSnapshot().path).toBe("/overview");
  expect(screen.queryByRole("dialog")).toBeNull();
  input.remove();
  fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
  await screen.findByRole("dialog", { name: "Search" });
  await userEvent.type(screen.getByRole("combobox"), "Journal");
  await userEvent.click(screen.getByRole("option", { name: "Journal" }));
  await screen.findByRole("heading", { name: "Journal" });
  act(() => router.navigate("/unknown"));
  await screen.findByRole("heading", { name: "Page not found" });
  expect(screen.getByRole("navigation", { name: "Main navigation" })).toBeTruthy();
});
it.each([
  [{ state: "synced", pending: 0, rejected: 0 }, "Synced"],
  [{ state: "syncing", pending: 2, rejected: 0 }, "Syncing…"],
  [{ state: "offline", pending: 3, rejected: 0 }, "Offline · 3 pending"],
  [{ state: "syncing", pending: 3, rejected: 2 }, "2 not saved"],
] as const)("status copy %s", (status, label) => expect(syncLabel(status)).toBe(label));
it("route error boundary provides an actionable reload instead of a blank page", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  function Broken(): never {
    throw new Error("Synthetic route failure");
  }
  render(
    <RouteBoundary>
      <Broken />
    </RouteBoundary>,
  );
  expect(screen.getByText("This page could not open")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Reload" })).toBeTruthy();
});

it("verification asks for the email when opened fresh, takes 6 to 8 digit codes, keeps a wrong code and enforces the resend cooldown (audit F-009)", async () => {
  sessionStorage.clear();
  const r = await runtime("verify");
  const verify = vi
    .spyOn(r.auth.client.auth, "verifyOtp")
    .mockResolvedValue({ data: { user: null, session: null }, error: { code: "otp_expired" } } as never);
  const resend = vi.spyOn(r.auth.client.auth, "resend");
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  await act(async () => {
    mount(r);
  });
  expect(screen.getByText("Enter your email and the code we sent to it")).toBeTruthy();
  expect((screen.getByRole("button", { name: "Resend in 60 s" }) as HTMLButtonElement).disabled).toBe(true);
  // Six digits wait for the button (the provider may send eight); a missing email is asked for first.
  await act(async () => {
    fireEvent.change(screen.getByLabelText("Code from the email"), { target: { value: "000000" } });
  });
  expect(verify).not.toHaveBeenCalled();
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Verify" }));
  });
  expect(screen.getByText("Enter a valid email")).toBeTruthy();
  expect(verify).not.toHaveBeenCalled();
  await act(async () => {
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "owner@example.test" } });
  });
  // Eight digits submit by themselves.
  await act(async () => {
    fireEvent.change(screen.getByLabelText("Code from the email"), { target: { value: "12345678" } });
  });
  expect(verify).toHaveBeenCalledWith({ email: "owner@example.test", token: "12345678", type: "signup" });
  expect(screen.getByText("That code didn't work. Try the newest code")).toBeTruthy();
  expect(fieldValue("Code from the email")).toBe("12345678");
  for (let n = 0; n < 18; n++)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
  expect(screen.getByRole("button", { name: "Resend in 42 s" })).toBeTruthy();
  for (let n = 0; n < 42; n++)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Resend" }));
  });
  expect(resend).toHaveBeenCalledWith({ type: "signup", email: "owner@example.test" });
  expect(screen.getByRole("button", { name: "Resend in 60 s" })).toBeTruthy();
});
it.each([false, true])("forgot password hides account existence, unknown=%s", async unknown => {
  const r = await runtime("forgot");
  const reset = vi
    .spyOn(r.auth.client.auth, "resetPasswordForEmail")
    .mockResolvedValue({ data: {}, error: unknown ? { code: "user_not_found" } : null } as never);
  mount(r);
  await screen.findByRole("heading", { name: "Forgot password" });
  await fill("Email", "owner@example.test");
  await userEvent.click(screen.getByRole("button", { name: "Send reset link" }));
  await screen.findByText("If an account exists, we sent a reset link to owner@example.test");
  expect(reset).toHaveBeenCalledWith("owner@example.test", { redirectTo: `${location.origin}/reset` });
});
it("password reset validates length, preserves input on failure and updates through auth before overview", async () => {
  const r = await runtime();
  history.replaceState(null, "", "/reset");
  const update = vi.spyOn(r.auth.client.auth, "updateUser");
  mount(r);
  await screen.findByRole("heading", { name: "Reset password" });
  await fill("New password", "short");
  await userEvent.click(screen.getByRole("button", { name: "Save password" }));
  await screen.findByText("Use at least 8 characters");
  expect(fieldValue("New password")).toBe("short");
  expect(update).not.toHaveBeenCalled();
  await fill("New password", "New-pass-123");
  await userEvent.click(screen.getByRole("button", { name: "Show password" }));
  expect((screen.getByLabelText("New password") as HTMLInputElement).type).toBe("text");
  await userEvent.click(screen.getByRole("button", { name: "Save password" }));
  await screen.findByRole("heading", { name: "Overview" });
  expect(update).toHaveBeenCalledWith({ password: "New-pass-123" });
});
it("email-not-confirmed moves to verification, and a busy submit is locked", async () => {
  const r = await runtime("sign-in");
  let reply!: (value: never) => void;
  const submit = vi.spyOn(r.auth.client.auth, "signInWithPassword").mockImplementation(
    () =>
      new Promise(resolve => {
        reply = resolve;
      }),
  );
  mount(r);
  await screen.findByRole("heading", { name: "Sign in" });
  await fill("Email", "unconfirmed@example.test");
  await fill("Password", "Synthetic-pass-1");
  const button = screen.getByRole("button", { name: "Sign in" });
  fireEvent.click(button);
  fireEvent.click(button);
  expect(submit).toHaveBeenCalledOnce();
  expect((button as HTMLButtonElement).disabled).toBe(true);
  expect(button.getAttribute("aria-busy")).toBe("true");
  await act(async () => {
    reply({ data: { user: null, session: null }, error: { code: "email_not_confirmed" } } as never);
  });
  await screen.findByRole("heading", { name: "Verify email" });
  expect(screen.getByText("unconfirmed@example.test")).toBeTruthy();
});
it("switching a known business uses its local name and preserves route/query while offline", async () => {
  const r = await runtime();
  const router = mount(r);
  await screen.findAllByText("Raza General Store");
  Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
  const orgs = r.workspace$.getSnapshot().orgs!,
    second = { ...fixture.organization, id: crypto.randomUUID(), name: "Second business" };
  const store = await openLocalStore(fixture.userId, second.id);
  await store.update(s => {
    s.organizations = [second];
    s.meta.synced_at = new Date().toISOString();
  });
  store.close();
  act(() => {
    orgs.businesses$.set([{ ...fixture.organization, name: "Cloud list name" }, second]);
    router.navigate("/journal?search=old");
  });
  expect(screen.getAllByText("Raza General Store").length).toBeGreaterThan(0);
  await userEvent.click(screen.getAllByRole("button", { name: "Switch business" })[0]!);
  await userEvent.click(screen.getByRole("menuitem", { name: "Second business" }));
  await screen.findAllByText("Second business");
  expect(router.getSnapshot().path + router.getSnapshot().search).toBe("/journal?search=old");
});

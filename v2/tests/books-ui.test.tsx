// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { App } from "../src/app/App";
import { Router } from "../src/app/router";
import { createShellRuntime } from "../src/dev/shell-runtime";
import { ordered } from "../src/data/outbox";
import fixture from "../src/dev/shell-fixture.json";
const stops: (() => void)[] = [];
beforeAll(async () => {
  configure({ asyncUtilTimeout: 5000 });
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
  await Promise.all([import("../src/app/books/ItemsPage"), import("../src/app/daily/EntryDrawer")]);
});
afterEach(async () => {
  cleanup();
  stops
    .splice(0)
    .reverse()
    .forEach(f => f());
  vi.restoreAllMocks();
  for (const d of await indexedDB.databases())
    if (d.name?.startsWith(`shop-pro-v2:${fixture.userId}:`))
      await new Promise<void>(resolve => {
        const r = indexedDB.deleteDatabase(d.name!);
        r.onsuccess = () => resolve();
      });
});
async function mount(route: string) {
  Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  history.replaceState(null, "", `/dev/shell?books=1&screen=${route}`);
  const runtime = await createShellRuntime();
  stops.push(() => {
    runtime.dispose();
    runtime.auth.dispose();
  });
  const router = new Router();
  stops.push(() => router.dispose());
  render(<App runtime={runtime} router={router} />);
  await waitFor(() => expect(runtime.workspace$.getSnapshot().book?.getSnapshot()).toBeTruthy());
  return {
    runtime,
    router,
    writes: runtime.workspace$.getSnapshot().book!,
    local: runtime.workspace$.getSnapshot().store!,
  };
}
it("adjustment previews exact stock, puts the below-zero engine error under quantity and posts once", async () => {
  const s = await mount("items");
  await screen.findByRole("table", { name: "Items" });
  const item = [...s.writes.getSnapshot()!.items.values()].find(i => i.name === "Basmati rice")!;
  await act(async () => {
    s.router.navigate(`/items?id=${item.id}&adjust=1`);
  });
  const dialog = await screen.findByRole("dialog", { name: "Adjust stock" });
  const qty = within(dialog).getByLabelText("Quantity change");
  fireEvent.change(qty, { target: { value: "-1000" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Post" }));
  await screen.findByText(/^Only [\d.,]+ .* in stock$/);
  expect(qty.getAttribute("aria-invalid")).toBe("true");
  expect(s.local.getSnapshot().outbox).toHaveLength(0);
  fireEvent.change(qty, { target: { value: "2.5" } });
  fireEvent.change(within(dialog).getByLabelText("Cost per unit"), { target: { value: "120" } });
  expect(within(dialog).getByText("22.5 kg")).toBeTruthy();
  const post = within(dialog).getByRole("button", { name: "Post" });
  fireEvent.click(post);
  fireEvent.click(post);
  await waitFor(() => expect(s.local.getSnapshot().outbox).toHaveLength(1));
  const entry = [...s.writes.getSnapshot()!.entries.values()].find(e => e.pending)!;
  expect(entry).toMatchObject({ kind: "stock_adjust", amount: 30000 });
});
it("profile and business saves queue accepted RPC fields; Settings closes over its preserved page", async () => {
  const s = await mount("items");
  await screen.findByRole("table", { name: "Items" });
  await act(async () => {
    s.router.navigate("/settings?tab=profile");
  });
  fireEvent.change(await screen.findByLabelText("Your name"), { target: { value: "Updated owner" } });
  fireEvent.click(screen.getByRole("button", { name: "Save profile" }));
  await waitFor(() => expect(s.local.getSnapshot().outbox).toHaveLength(1));
  await userEvent.click(screen.getByRole("tab", { name: "Business" }));
  fireEvent.change(screen.getByLabelText("Business name"), { target: { value: "Updated shop" } });
  fireEvent.click(screen.getByRole("button", { name: "Save business" }));
  await waitFor(() => expect(s.local.getSnapshot().outbox).toHaveLength(2));
  expect(ordered(s.local.getSnapshot().outbox).map(i => [i.fn, i.args.p])).toMatchObject([
    ["save_profile", { name: "Updated owner" }],
    ["save_organization", { name: "Updated shop", fy_start_month: 7 }],
  ]);
  await userEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(s.router.getSnapshot().path).toBe("/items");
  expect(await screen.findByRole("table", { name: "Items" })).toBeTruthy();
});
it("offline close and reopen cannot queue a request", async () => {
  const s = await mount("settings&tab=books");
  expect(await screen.findByText("Connect to the internet to close or reopen the books")).toBeTruthy();
  expect((screen.getByRole("button", { name: "Close books" }) as HTMLButtonElement).disabled).toBe(true);
  await expect(s.writes.write("close_books", { through: "2026-12-20" })).rejects.toMatchObject({
    code: "offline",
  });
  await expect(s.writes.write("reopen_books")).rejects.toMatchObject({ code: "offline" });
  expect(s.local.getSnapshot().outbox).toHaveLength(0);
});
it("a corrupted balance sheet exposes the exact paisa difference", async () => {
  const s = await mount("items");
  await screen.findByRole("table", { name: "Items" });
  const book = s.writes.getSnapshot()!,
    cash = book.roleAccount("cash").id,
    line = [...book.lines.values()].flat().find(l => l.account_id === cash)!;
  book.indexes.put(book.entries.get(line.entry_id)!, { ...line, debit: line.debit + 1 });
  await act(async () => {
    s.router.navigate("/balance");
  });
  expect((await screen.findByRole("alert")).textContent).toBe(
    "The books don't balance by Rs 0.01. Contact support",
  );
});
it("security enrol, verify, current-code removal and password errors use Auth with errors in place", async () => {
  const s = await mount("settings&tab=security");
  const enrol = vi.spyOn(s.runtime.auth, "enrollTotp"),
    verify = vi.spyOn(s.runtime.auth, "verifyTotp"),
    remove = vi.spyOn(s.runtime.auth, "unenrollTotp").mockRejectedValue(new Error("Use the newest code")),
    password = vi
      .spyOn(s.runtime.auth, "changePassword")
      .mockRejectedValue(new Error("Current password is wrong"));
  await userEvent.click(await screen.findByRole("button", { name: "Enable two-step verification" }));
  expect(enrol).toHaveBeenCalledOnce();
  expect(screen.getByRole("img", { name: "Authenticator QR code" })).toBeTruthy();
  expect((screen.getByLabelText("Authenticator secret") as HTMLInputElement).value).toBe("JBSWY3DPEHPK3PXP");
  fireEvent.change(screen.getByLabelText("Verification code"), { target: { value: "123456" } });
  await userEvent.click(screen.getByRole("button", { name: "Verify code" }));
  await screen.findByText("Two-step verification is enabled");
  expect(verify).toHaveBeenCalledWith("synthetic-factor", "123456");
  await userEvent.click(screen.getByRole("button", { name: "Remove" }));
  fireEvent.change(screen.getByLabelText("Current verification code"), { target: { value: "000000" } });
  await userEvent.click(screen.getByRole("button", { name: "Remove two-step verification" }));
  expect(await screen.findByText("Use the newest code")).toBeTruthy();
  expect(remove).toHaveBeenCalledWith(expect.any(String), "000000");
  fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "wrong-password" } });
  fireEvent.change(screen.getByLabelText("New password"), { target: { value: "new-password" } });
  await userEvent.click(screen.getByRole("button", { name: "Change password" }));
  expect(password).toHaveBeenCalledWith("wrong-password", "new-password");
  expect(await screen.findByText("Current password is wrong")).toBeTruthy();
});
it("close books starts at the end of last month and spells out what closing does", async () => {
  await mount("settings&tab=books");
  expect(await screen.findByText(/Closing stops anyone adding or changing entries/)).toBeTruthy();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date()),
    picked = screen.getByLabelText(/^Close through/).textContent!;
  expect(new Date(`${picked} UTC`).toISOString().slice(0, 7) < today.slice(0, 7)).toBe(true);
});
it("work left unsent for hours is announced above the page, and clears once it is sent", async () => {
  const s = await mount("items");
  await screen.findByRole("table", { name: "Items" });
  await act(async () => {
    await s.local.update(state => {
      state.outbox.push({
        op_id: "old",
        fn: "save_profile",
        args: { p: { name: "Owner" } },
        created_at: new Date(Date.now() - 3 * 3600_000).toISOString(),
        status: "queued",
        attempts: 0,
      });
    });
  });
  expect(await screen.findByText(/1 change is only on this device since/)).toBeTruthy();
  await act(async () => {
    await s.local.update(state => {
      state.outbox = [];
    });
  });
  await waitFor(() => expect(screen.queryByText(/only on this device/)).toBeNull());
});

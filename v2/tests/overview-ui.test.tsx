// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { App } from "../src/app/App";
import { Router } from "../src/app/router";
import { createShellRuntime } from "../src/dev/shell-runtime";
import { overviewReport } from "../src/engine/daily-reports";
import { ageing } from "../src/engine/reports";
import { formatMoney } from "../src/lib/money";
import fixture from "../src/dev/shell-fixture.json";
import { avatarAssignments } from "../src/lib/avatar-assign";
import { presetSrc } from "../src/lib/avatars.art";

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
  await Promise.all([
    import("../src/app/pages/OverviewPage"),
    import("../src/app/pages/PeoplePage"),
    import("../src/app/daily/EntryDrawer"),
    import("../src/app/daily/NewEntryDrawer"),
  ]);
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
        const req = indexedDB.deleteDatabase(d.name!);
        req.onsuccess = () => resolve();
      });
});
async function mount(screenName = "overview") {
  Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  history.replaceState(null, "", `/dev/shell?daily=1&screen=${screenName}`);
  const runtime = await createShellRuntime();
  stops.push(() => {
    runtime.dispose();
    runtime.auth.dispose();
  });
  const router = new Router();
  stops.push(() => router.dispose());
  render(<App runtime={runtime} router={router} />);
  await waitFor(() => expect(runtime.workspace$.getSnapshot().book?.getSnapshot()).toBeTruthy());
  if (screenName === "overview") {
    await screen.findByRole("heading", { name: "Overview" });
    await screen.findByRole("heading", { name: "To collect" });
  }
  const writes = runtime.workspace$.getSnapshot().book!;
  return { writes, local: runtime.workspace$.getSnapshot().store!, book: () => writes.getSnapshot()! };
}
const rs = (paisa: number) => formatMoney(paisa, { rs: true });

it("the four rolling figures carry the exact amounts from the books as their names", async () => {
  const s = await mount(),
    b = s.book(),
    r = overviewReport(b, { from: `${b.today.slice(0, 7)}-01`, to: b.today });
  const figures = within(screen.getByRole("region", { name: "Key figures" }));
  for (const amount of [r.net, r.income, r.expenses, r.cashTotal])
    expect(figures.getByRole("img", { name: rs(amount) })).toBeTruthy();
});

it("Receive on To collect posts one Payment in for the person: cash and their balance move, profit does not", async () => {
  const s = await mount(),
    before = s.book(),
    customer = [...before.people.values()].find(p => p.kind === "customer")!;
  const owed = ageing(before, "receivable", before.today).find(r => r.person_id === customer.id)!.total,
    cash = before.roleAccount("cash").id;
  const income = overviewReport(before, { from: `${before.today.slice(0, 7)}-01`, to: before.today }).income;
  fireEvent.click(screen.getAllByRole("button", { name: "Receive" })[0]!);
  const dialog = await screen.findByRole("dialog", { name: "Receive payment" });
  const amount = within(dialog).getByLabelText("Amount", { exact: true });
  // More than they owe asks first; changing the amount queues nothing.
  fireEvent.change(amount, { target: { value: formatMoney(owed + 100) } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Receive payment" }));
  const ask = await screen.findByRole("dialog", { name: "Keep Rs 1 as an advance?" });
  expect(ask.textContent).toContain(rs(owed));
  fireEvent.click(within(ask).getByRole("button", { name: "Change amount" }));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Keep Rs 1 as an advance?" })).toBeNull());
  expect(s.local.getSnapshot().outbox).toHaveLength(0);
  fireEvent.change(amount, { target: { value: "1,000" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Receive payment" }));
  await waitFor(() => expect(s.local.getSnapshot().outbox).toHaveLength(1));
  const after = s.book(),
    entry = [...after.entries.values()].find(
      e => e.kind === "receive" && e.date === after.today && e.pending,
    )!;
  expect(entry.input).toEqual({ money_account_id: cash, person_id: customer.id, amount: 100000 });
  expect(ageing(after, "receivable", after.today).find(r => r.person_id === customer.id)!.total).toBe(
    owed - 100000,
  );
  expect(overviewReport(after, { from: `${after.today.slice(0, 7)}-01`, to: after.today }).income).toBe(
    income,
  );
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Receive payment" })).toBeNull());
});

it("N opens New entry with the full Quick entry form and posts from the drawer", async () => {
  const s = await mount();
  fireEvent.keyDown(document.body, { key: "n" });
  const drawer = await screen.findByRole("dialog", { name: "New entry" });
  expect(within(drawer).getByRole("button", { name: "More types" })).toBeTruthy();
  fireEvent.change(within(drawer).getByLabelText("Amount", { exact: true }), { target: { value: "250" } });
  fireEvent.click(within(drawer).getByRole("button", { name: "Post entry" }));
  await waitFor(() => expect(s.local.getSnapshot().outbox).toHaveLength(1));
  const posted = [...s.book().entries.values()].find(e => e.pending)!;
  expect([posted.kind, posted.amount]).toEqual(["sale", 25000]);
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "New entry" })).toBeNull());
});

it("a recent transaction opens its receipt with history, print and edit", async () => {
  await mount();
  const recent = screen.getByRole("heading", { name: "Recent transactions" }).closest("section")!;
  fireEvent.click(within(recent).getAllByRole("listitem")[0]!);
  const receipt = await screen.findByRole("article", { name: "Receipt" });
  expect(within(receipt).getByText("Posted and synced")).toBeTruthy();
  const drawer = receipt.closest("[role=dialog]") as HTMLElement;
  for (const name of [/Print or PDF/, /Edit/, /Delete/])
    expect(within(drawer).getByRole("button", { name })).toBeTruthy();
  expect(within(drawer).getByText("History")).toBeTruthy();
});

it("people show the same avatar on every screen, and a new person gets a free one of their own", async () => {
  const s = await mount("people"),
    before = s.book();
  const map = avatarAssignments([...before.people.values()]),
    customer = [...before.people.values()].find(p => p.kind === "customer")!;
  const row = await screen.findByRole("row", { name: new RegExp(customer.name) });
  expect(
    within(row).getByRole("img", { name: customer.name }).querySelector("img")!.getAttribute("src"),
  ).toBe(presetSrc(map.get(customer.id)!));
  fireEvent.click(screen.getByRole("button", { name: "Add person" }));
  const drawer = await screen.findByRole("dialog", { name: "Add person" });
  const shown = () =>
    within(drawer)
      .getByRole("img", { name: /New person|Bilal/ })
      .querySelector("img")!
      .getAttribute("src");
  const first = shown();
  fireEvent.click(within(drawer).getByRole("button", { name: "Shuffle avatar" }));
  expect(shown()).not.toBe(first);
  fireEvent.change(within(drawer).getByLabelText("Name"), { target: { value: "Bilal Ahmed" } });
  const chosen = shown();
  fireEvent.click(within(drawer).getByRole("button", { name: /^(Save|Add person)$/ }));
  await waitFor(() => expect(s.local.getSnapshot().outbox.some(i => i.fn === "save_person")).toBe(true));
  const added = [...s.book().people.values()].find(p => p.name === "Bilal Ahmed")!;
  expect(added.photo_path).toMatch(/^avatar:\d{3}$/);
  expect(presetSrc(added.photo_path!)).toBe(chosen);
  expect([...map.values()]).not.toContain(added.photo_path);
});

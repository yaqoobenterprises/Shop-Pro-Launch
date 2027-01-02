// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { App } from "../src/app/App";
import { Router } from "../src/app/router";
import { createShellRuntime } from "../src/dev/shell-runtime";
import { accountBalances } from "../src/engine/reports";
import { bookPage, sampleBook } from "../src/dev/daily-fixture";
import { applyPage } from "../src/data/book-store";
import { ordered } from "../src/data/outbox";
import { closeNewEntry } from "../src/app/daily/new-entry";
import { formFromEntry } from "../src/app/daily/draft";
import { receiptOf } from "../src/app/daily/EntryReceipt";
import { toast, Toast } from "../src/ui/Toast";
import fixture from "../src/dev/shell-fixture.json";
vi.mock("../src/ui/Toast", async original => {
  const m = await original<typeof import("../src/ui/Toast")>();
  return { ...m, toast: vi.fn(m.toast) };
});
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
  await Promise.all([import("../src/app/pages/EntryPage"), import("../src/app/daily/EntryDrawer")]);
});
afterEach(async () => {
  act(() => closeNewEntry());
  cleanup();
  stops
    .splice(0)
    .reverse()
    .forEach(f => f());
  for (const r of vi.mocked(toast).mock.results) if (typeof r.value === "function") r.value();
  vi.useRealTimers();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  localStorage.clear();
  const dbs = await indexedDB.databases();
  for (const d of dbs)
    if (d.name?.startsWith(`shop-pro-v2:${fixture.userId}:`))
      await new Promise<void>(resolve => {
        const req = indexedDB.deleteDatabase(d.name!);
        req.onsuccess = () => resolve();
      });
});
async function mount(path = "entry", search = "") {
  Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  history.replaceState(null, "", `/dev/shell?screen=${path}${search}`);
  const runtime = await createShellRuntime();
  stops.push(() => {
    runtime.dispose();
    runtime.auth.dispose();
  });
  const router = new Router();
  stops.push(() => router.dispose());
  render(<App runtime={runtime} router={router} />);
  await waitFor(() => expect(runtime.workspace$.getSnapshot().book?.getSnapshot()).toBeTruthy());
  await screen.findByRole("heading", {
    name:
      path === "entry"
        ? "Quick entry"
        : path === "rejected" || path === "set-aside"
          ? "Overview"
          : path === "people"
            ? "People"
            : path === "transactions"
              ? "Transactions"
              : "Overview",
  });
  return {
    runtime,
    router,
    writes: runtime.workspace$.getSnapshot().book!,
    local: runtime.workspace$.getSnapshot().store!,
  };
}
it.each(["click-click", "enter-enter", "click-enter"])(
  "%s posts once with one durable outbox item",
  async gesture => {
    const s = await mount(),
      input = await screen.findByLabelText("Amount", { exact: true });
    fireEvent.change(input, { target: { value: "1200+350" } });
    const button = screen.getByRole("button", { name: "Post entry" });
    if (gesture === "enter-enter") {
      fireEvent.keyDown(input, { key: "Enter" });
      fireEvent.keyDown(input, { key: "Enter" });
    } else {
      fireEvent.click(button);
      if (gesture === "click-click") fireEvent.click(button);
      else fireEvent.keyDown(input, { key: "Enter" });
    }
    await waitFor(() => expect(s.local.getSnapshot().outbox).toHaveLength(1));
    expect([...s.writes.getSnapshot()!.entries.values()]).toHaveLength(1);
    expect([...s.writes.getSnapshot()!.entries.values()][0]?.amount).toBe(155000);
    expect(screen.getByRole("img", { name: "Waiting to sync" })).toBeTruthy();
    expect(screen.getByText("Includes 1 pending entry")).toBeTruthy();
    // The message comes a moment after the entry. Left open, it would show in the next test.
    await screen.findByRole("button", { name: "Undo" });
  },
);
it("lost local reply retries the original draft id and input before resetting", async () => {
  const s = await mount(),
    input = await screen.findByLabelText("Amount", { exact: true }),
    original = s.writes.post.bind(s.writes);
  let first = true;
  const spy = vi.spyOn(s.writes, "post").mockImplementation(async d => {
    const result = await original(d);
    if (first) {
      first = false;
      throw new Error("Reply was lost. Try again.");
    }
    return result;
  });
  fireEvent.change(input, { target: { value: "1550" } });
  fireEvent.click(screen.getByRole("button", { name: "Post entry" }));
  await screen.findByText("Reply was lost. Try again.");
  expect((input as HTMLInputElement).value).toBe("1550");
  fireEvent.click(screen.getByRole("button", { name: "Post entry" }));
  await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
  expect(spy.mock.calls[0]?.[0].id).toBe(spy.mock.calls[1]?.[0].id);
  expect(s.local.getSnapshot().outbox).toHaveLength(1);
  await screen.findByRole("button", { name: "Undo" });
});
it("engine field error keeps input and queues nothing", async () => {
  const s = await mount(),
    input = await screen.findByLabelText("Amount", { exact: true });
  fireEvent.change(input, { target: { value: "12..50" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Enter an amount");
  expect(input.getAttribute("aria-invalid")).toBe("true");
  expect((input as HTMLInputElement).value).toBe("12..50");
  expect(s.local.getSnapshot().outbox).toHaveLength(0);
});
it("date and picker Enter never implicitly submit the entry form", async () => {
  const s = await mount(),
    amount = await screen.findByLabelText("Amount");
  fireEvent.change(amount, { target: { value: "1550" } });
  await userEvent.click(screen.getByRole("button", { name: /^Date:/ }));
  await userEvent.click(screen.getByRole("button", { name: "02 Dec 2026" }));
  expect(s.local.getSnapshot().outbox).toHaveLength(0);
  await userEvent.click(screen.getByRole("button", { name: /^All accounts: Choose income account/ }));
  await userEvent.keyboard("{Enter}");
  expect(s.local.getSnapshot().outbox).toHaveLength(0);
  expect((screen.getByLabelText("Amount") as HTMLInputElement).value).toBe("1,550");
});
it("post Undo changes only the posted entry and restores every offline balance", async () => {
  const s = await mount(),
    input = await screen.findByLabelText("Amount", { exact: true }),
    before = accountBalances(s.writes.getSnapshot()!, "2099-01-01");
  fireEvent.change(input, { target: { value: "1550" } });
  fireEvent.click(screen.getByRole("button", { name: "Post entry" }));
  await screen.findByRole("button", { name: "Undo" });
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  await screen.findByText("Undone");
  expect(accountBalances(s.writes.getSnapshot()!, "2099-01-01")).toEqual(before);
  expect(ordered(s.local.getSnapshot().outbox).map(i => i.fn)).toEqual(["post_entry", "delete_entry"]);
});
it("Undo stops being offered after five seconds", () => {
  vi.useFakeTimers();
  render(<Toast />);
  const action = vi.fn();
  act(() => {
    toast("Sale · Rs 490", { label: "Undo", onClick: action });
  });
  expect(screen.getByRole("button", { name: "Undo" })).toBeTruthy();
  act(() => {
    vi.advanceTimersByTime(5001);
  });
  expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  expect(action).not.toHaveBeenCalled();
});
it("delete confirmation and Undo restore the same entry offline", async () => {
  const s = await mount(),
    input = await screen.findByLabelText("Amount");
  fireEvent.change(input, { target: { value: "490" } });
  fireEvent.click(screen.getByRole("button", { name: "Post entry" }));
  await waitFor(() => expect(s.local.getSnapshot().outbox).toHaveLength(1));
  const id = [...s.writes.getSnapshot()!.entries.keys()][0]!;
  for (const r of vi.mocked(toast).mock.results) if (typeof r.value === "function") act(() => r.value());
  await act(async () => {
    s.router.navigate(`/entry?edit=${id}`);
  });
  const drawer = await screen.findByRole("dialog", { name: "Sale" });
  fireEvent.click(within(drawer).getByRole("button", { name: "Delete" }));
  const confirm = await screen.findByRole("dialog", { name: "Delete entry waiting to sync?" });
  fireEvent.click(within(confirm).getByRole("button", { name: "Delete" }));
  await screen.findByRole("button", { name: "Undo" });
  expect(s.writes.getSnapshot()!.entries.get(id)?.deleted_at).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  await screen.findByText("Undone");
  expect(s.writes.getSnapshot()!.entries.get(id)).toMatchObject({ deleted_at: null, amount: 49000 });
});
it("rejected review exposes message and Post again creates a fresh request", async () => {
  const s = await mount("rejected");
  await screen.findAllByRole("button", { name: "2 not saved" });
  await userEvent.click(screen.getAllByRole("button", { name: "2 not saved" })[0]!);
  fireEvent.click(screen.getAllByRole("button", { name: "Review" })[0]!);
  const drawer = await screen.findByRole("dialog", { name: "Review entry" });
  expect(within(drawer).getByRole("alert").textContent).toBe("Books are closed through 30 Sep 2026");
  fireEvent.click(within(drawer).getByRole("button", { name: "Post again" }));
  await waitFor(() =>
    expect(s.local.getSnapshot().outbox.filter(i => i.status === "queued")).toHaveLength(1),
  );
  expect(s.local.getSnapshot().outbox.find(i => i.status === "queued")!.op_id).not.toMatch(/^91910000/);
});
it("a sale the server could not finish counts, says so on its row, and can be tried again", async () => {
  const s = await mount("set-aside");
  await waitFor(() => expect(s.writes.getSnapshot()!.entries.size).toBeGreaterThan(0));
  // It counts like any other waiting entry and nothing opens by itself.
  const id = s.local.getSnapshot().outbox[0]!.op_id;
  expect(s.writes.getSnapshot()!.entries.get(id)).toMatchObject({ amount: 125000, pending: true });
  expect(screen.queryByRole("dialog")).toBeNull();
  await screen.findAllByRole("button", { name: "1 not saved yet" });
  await act(async () => s.router.navigate("/transactions"));
  const row = (await screen.findByText("Not saved yet")).closest("tr")!;
  await userEvent.click(row);
  const receipt = await screen.findByRole("dialog");
  expect(receipt.textContent).toContain("Not saved yet. It counts here and the app keeps trying.");
  // Changing it goes through its review, so it stays one request.
  fireEvent.click(within(receipt).getByRole("button", { name: "Edit" }));
  const drawer = await screen.findByRole("dialog", { name: "Review entry" });
  expect(within(drawer).getByRole("alert").textContent).toContain("The server could not save this yet");
  fireEvent.click(within(drawer).getByRole("button", { name: "Try again" }));
  await waitFor(() =>
    expect(s.local.getSnapshot().outbox).toMatchObject([{ op_id: id, status: "queued", attempts: 0 }]),
  );
  expect(s.writes.getSnapshot()!.entries.get(id)).toMatchObject({ amount: 125000, pending: true });
  await waitFor(() => expect(screen.queryByText("Not saved yet")).toBeNull());
});
it("conflict opens server version, shows the user's draft in plain words and puts it back on request", async () => {
  const s = await mount("overview"),
    remote = sampleBook(),
    page = bookPage(remote),
    e = page.entries.find(e => e.kind === "sale")!;
  await act(async () => {
    await s.local.update(state => {
      applyPage(state, page);
      state.outbox.push({
        op_id: "conflict-ui",
        fn: "update_entry",
        attempts: 1,
        status: "rejected",
        created_at: "2026-12-20T12:00:00Z",
        args: { p: { id: e.id, kind: e.kind, date: e.date, memo: "My preserved changes", input: e.input } },
        error: { code: "conflict", message: "Changed on another device", retryable: false },
      });
    });
  });
  const drawer = await screen.findByRole("dialog", { name: "Review entry" });
  expect(
    within(drawer).getByText("Someone else changed this entry. Your changes are kept below"),
  ).toBeTruthy();
  const kept = within(drawer).getByRole("region", { name: "Your changes" });
  expect(within(kept).getByText("My preserved changes")).toBeTruthy();
  expect(kept.textContent).not.toMatch(/[{}"]|account_id|[0-9a-f]{8}-/);
  expect((within(drawer).getByLabelText("Note") as HTMLInputElement).value).toBe(e.memo);
  fireEvent.click(within(kept).getByRole("button", { name: "Use my changes" }));
  expect((within(drawer).getByLabelText("Note") as HTMLInputElement).value).toBe("My preserved changes");
  fireEvent.click(within(drawer).getByRole("button", { name: "Post again" }));
  await waitFor(() => expect(s.writes.getSnapshot()!.entries.get(e.id)?.memo).toBe("My preserved changes"));
});
it("query filters survive Back and unknown people have a recovery link", async () => {
  const s = await mount("transactions");
  await screen.findByLabelText("Search transactions");
  fireEvent.click(screen.getByRole("button", { name: "Sales" }));
  expect(location.search).toContain("type=sale");
  fireEvent.click(screen.getByRole("button", { name: "Expenses" }));
  expect(location.search).toContain("type=expense");
  await act(async () => {
    history.back();
  });
  await waitFor(() => expect(location.search).toContain("type=sale"));
  await act(async () => {
    s.router.navigate("/people?id=unknown");
  });
  expect(await screen.findByText("This person no longer exists")).toBeTruthy();
});
it("Add person drawer saves opening offline in order and existing edit has no opening/type", async () => {
  const s = await mount("people");
  fireEvent.click(await screen.findByRole("button", { name: "Add person" }));
  const drawer = await screen.findByRole("dialog", { name: "Add person" });
  fireEvent.change(within(drawer).getByLabelText("Name"), { target: { value: "Daily customer" } });
  fireEvent.change(within(drawer).getByLabelText("Opening balance"), { target: { value: "4500" } });
  fireEvent.click(within(drawer).getByRole("button", { name: "Add person" }));
  await waitFor(() =>
    expect(ordered(s.local.getSnapshot().outbox).map(i => i.fn)).toEqual(["save_person", "post_entry"]),
  );
  const person = [...s.writes.getSnapshot()!.people.values()].find(p => p.name === "Daily customer")!;
  await act(async () => {
    s.router.navigate(`/people?id=${person.id}`);
  });
  fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
  const edit = await screen.findByRole("dialog", { name: "Edit person" });
  expect(within(edit).queryByLabelText("Opening balance")).toBeNull();
  expect(within(edit).queryByRole("tablist", { name: "Person type" })).toBeNull();
});
it("each bank is its own payment button with its balance, and the entry posts to the bank chosen", async () => {
  const s = await mount(),
    book = s.writes.getSnapshot()!,
    bank = [...book.accounts.values()].find(a => a.role === "bank")!;
  const button = screen.getByRole("button", { name: new RegExp(`^${bank.name} Rs `) });
  expect(screen.getByRole("button", { name: /^Cash Rs / }).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(button);
  expect(button.getAttribute("aria-pressed")).toBe("true");
  fireEvent.change(screen.getByLabelText("Amount", { exact: true }), { target: { value: "3x150" } });
  fireEvent.click(screen.getByRole("button", { name: "Post entry" }));
  await waitFor(() => expect(s.local.getSnapshot().outbox).toHaveLength(1));
  const entry = [...s.writes.getSnapshot()!.entries.values()][0]!;
  expect(entry.amount).toBe(45000);
  expect((entry.input as Record<string, unknown>).money_account_id).toBe(bank.id);
  // The next entry starts from the same bank.
  expect(
    screen.getByRole("button", { name: new RegExp(`^${bank.name} Rs `) }).getAttribute("aria-pressed"),
  ).toBe("true");
});
it("an error sits in its label row and clears as soon as the field is answered", async () => {
  await mount("entry", "&kind=receive");
  fireEvent.click(await screen.findByRole("button", { name: "Post entry" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Enter an amount");
  fireEvent.change(screen.getByLabelText("Amount", { exact: true }), { target: { value: "100" } });
  expect(screen.queryByRole("alert")).toBeNull();
});
it("the journal shows beside Post entry, worked out live, and Alt+2 switches to Expense", async () => {
  await mount();
  const journal = screen.getByRole("group", { name: "Journal preview" });
  expect(journal.textContent).toContain("Cash in hand");
  expect(journal.textContent).not.toContain("Dr = Cr");
  fireEvent.change(screen.getByLabelText("Amount", { exact: true }), { target: { value: "1550" } });
  expect(journal.textContent).toContain("Rs 1,550");
  expect(journal.textContent).toContain("Dr = Cr");
  fireEvent.keyDown(document, { key: "2", code: "Digit2", altKey: true });
  await waitFor(() => expect(location.search).toContain("kind=expense"));
  expect(screen.getByText("Expense account")).toBeTruthy();
});
it.each([
  ["page", "Quick entry"],
  ["drawer", "New entry"],
])("a form left open overnight on the %s posts on the new day, and a picked date stays", async where => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-20T18:00:00Z") });
  const s = await mount(where === "page" ? "entry" : "overview");
  if (where === "drawer") fireEvent.click(screen.getAllByRole("button", { name: /New entry/ })[0]!);
  const scope =
    where === "page"
      ? within(await screen.findByRole("region", { name: "New entry" }))
      : within(await screen.findByRole("dialog", { name: "New entry" }));
  expect((await scope.findByLabelText(/^Date:/)).textContent).toBe("Today, 20 Dec");
  vi.setSystemTime(new Date("2026-12-21T04:00:00Z"));
  act(() => {
    window.dispatchEvent(new Event("focus"));
  });
  await waitFor(() => expect(scope.getByLabelText(/^Date:/).textContent).toBe("Today, 21 Dec"));
  expect(scope.queryByText("Not today")).toBeNull();
  fireEvent.click(scope.getByLabelText(/^Date:/));
  fireEvent.click(await screen.findByRole("button", { name: "Yesterday" }));
  expect(scope.getByText("Not today")).toBeTruthy();
  vi.setSystemTime(new Date("2026-12-22T04:00:00Z"));
  act(() => {
    window.dispatchEvent(new Event("focus"));
  });
  await waitFor(() => expect(s.writes.getSnapshot()!.today).toBe("2026-12-22"));
  expect(scope.getByLabelText(/^Date:/).textContent).toBe("Sun, 20 Dec");
});
it("posting right after the computer wakes uses the new day even before the form redraws", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-20T18:00:00Z") });
  const s = await mount(),
    input = await screen.findByLabelText("Amount", { exact: true });
  fireEvent.change(input, { target: { value: "500" } });
  vi.setSystemTime(new Date("2026-12-21T04:00:00Z"));
  fireEvent.click(screen.getByRole("button", { name: "Post entry" }));
  await waitFor(() => expect(s.local.getSnapshot().outbox).toHaveLength(1));
  expect([...s.writes.getSnapshot()!.entries.values()][0]?.date).toBe("2026-12-21");
  await waitFor(() => expect(screen.getByLabelText(/^Date:/).textContent).toBe("Today, 21 Dec"));
});
it("a purchase takes the price of the whole row, and going back to the cost of one drops it", async () => {
  const s = await mount("entry", "&daily=1&kind=purchase"),
    item = [...s.writes.getSnapshot()!.items.values()][0]!;
  fireEvent.click(await screen.findByLabelText("Item 1"));
  fireEvent.click(await screen.findByRole("option", { name: new RegExp(item.name) }));
  fireEvent.change(screen.getByLabelText("Quantity 1"), { target: { value: "12" } });
  fireEvent.change(screen.getByLabelText("Total 1"), { target: { value: "1000" } });
  expect((screen.getByLabelText("Cost 1") as HTMLInputElement).value).toBe("83.33");
  // The typed total stays when the quantity changes; the cost of one follows.
  fireEvent.change(screen.getByLabelText("Quantity 1"), { target: { value: "8" } });
  expect((screen.getByLabelText("Cost 1") as HTMLInputElement).value).toBe("125");
  fireEvent.change(screen.getByLabelText("Cost 1"), { target: { value: "100" } });
  expect((screen.getByLabelText("Total 1") as HTMLInputElement).value).toBe("800");
  fireEvent.change(screen.getByLabelText("Quantity 1"), { target: { value: "12" } });
  fireEvent.change(screen.getByLabelText("Total 1"), { target: { value: "1000" } });
  fireEvent.click(screen.getByRole("button", { name: "Post entry" }));
  await waitFor(() => expect(s.local.getSnapshot().outbox).toHaveLength(1));
  expect((s.local.getSnapshot().outbox[0]!.args.p as { input: { items: unknown[] } }).input.items).toEqual([
    { item_id: item.id, qty: 12, unit_cost: 8333, amount: 100000 },
  ]);
  const entry = [...s.writes.getSnapshot()!.entries.values()].find(e => e.pending)!;
  expect(entry.amount).toBe(100000);
  // Opening it again shows what was typed, and the receipt never shows a sum that does not add up.
  expect(formFromEntry(s.writes.getSnapshot()!, entry).rows[0]).toMatchObject({
    qty: "12",
    price: "83.33",
    total: "1,000",
  });
  expect(receiptOf(s.writes.getSnapshot()!, entry).lines).toEqual([
    { label: item.name, detail: `12 ${item.unit}`, amount: 100000 },
  ]);
});
it("a refund bigger than any recent sale is pointed out but can still be posted", async () => {
  const s = await mount("entry", "&daily=1&kind=sale_return"),
    input = await screen.findByLabelText("Amount", { exact: true });
  fireEvent.change(input, { target: { value: "50" } });
  expect(screen.queryByText(/Bigger than any sale/)).toBeNull();
  fireEvent.change(input, { target: { value: "900000" } });
  expect(screen.getByText("Bigger than any sale in 30 days")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Post entry" }));
  // More than the cash in hand too, so it asks once.
  fireEvent.click(await screen.findByRole("button", { name: "Save anyway" }));
  await waitFor(() => expect(s.local.getSnapshot().outbox).toHaveLength(1));
});

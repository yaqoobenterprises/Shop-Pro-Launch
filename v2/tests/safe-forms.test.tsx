// @vitest-environment jsdom
// Release 1 (27 Dec 2026): the screens never surprise: old balances, old forms, refused work and archives.
import "fake-indexeddb/auto";
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { App } from "../src/app/App";
import { Router } from "../src/app/router";
import { createShellRuntime } from "../src/dev/shell-runtime";
import { bookPage } from "../src/dev/daily-fixture";
import { applyPage } from "../src/data/book-store";
import { peopleSummary } from "../src/engine/daily-reports";
import { toast } from "../src/ui/Toast";
import type { OutboxItem } from "../src/data/types";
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
  await Promise.all([
    import("../src/app/pages/EntryPage"),
    import("../src/app/daily/EntryDrawer"),
    import("../src/app/pages/PeoplePage"),
  ]);
});
afterEach(async () => {
  cleanup();
  stops
    .splice(0)
    .reverse()
    .forEach(f => f());
  for (const r of vi.mocked(toast).mock.results) if (typeof r.value === "function") r.value();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  for (const d of await indexedDB.databases())
    if (d.name?.startsWith(`shop-pro-v2:${fixture.userId}:`))
      await new Promise<void>(resolve => {
        const req = indexedDB.deleteDatabase(d.name!);
        req.onsuccess = () => resolve();
      });
});
/** The sample shop, offline: Ahmed Khan owes Rs 4,500 on 20 Dec 2026. */
async function mount(path = "/entry") {
  Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  history.replaceState(null, "", "/dev/shell?daily=1&screen=overview");
  const runtime = await createShellRuntime();
  stops.push(() => {
    runtime.dispose();
    runtime.auth.dispose();
  });
  history.replaceState(null, "", path);
  const router = new Router();
  stops.push(() => router.dispose());
  render(<App runtime={runtime} router={router} />);
  await waitFor(() => expect(runtime.workspace$.getSnapshot().book?.getSnapshot()).toBeTruthy());
  const { book, store } = runtime.workspace$.getSnapshot(),
    writes = book!,
    local = store!;
  const ahmed = [...writes.getSnapshot()!.people.values()].find(p => p.kind === "customer")!;
  const go = (to: string) =>
    act(async () => {
      router.navigate(to);
    });
  const owes = () =>
    peopleSummary(writes.getSnapshot()!, writes.getSnapshot()!.today).rows.find(
      r => r.person.id === ahmed.id,
    )!;
  const refuse = (
    item: Partial<OutboxItem> & Pick<OutboxItem, "fn" | "args">,
    code: string,
    message: string,
  ) =>
    act(async () => {
      await local.update(s => {
        s.outbox.push({
          op_id: crypto.randomUUID(),
          attempts: 1,
          status: "rejected",
          created_at: "2026-12-20T12:00:00Z",
          error: { code, message, retryable: false },
          ...item,
        } as OutboxItem);
      });
    });
  return {
    runtime,
    router,
    writes,
    local,
    ahmed,
    go,
    owes,
    refuse,
    queued: () => local.getSnapshot().outbox.filter(i => i.status === "queued"),
  };
}
const amount = async (within_: { findByLabelText: typeof screen.findByLabelText } = screen) =>
  (await within_.findByLabelText("Amount", { exact: true })) as HTMLInputElement;
const post = () => fireEvent.click(screen.getByRole("button", { name: "Post entry" }));

it("a Receive link fills what is owed on the entry's date, follows the date, and is used up by posting", async () => {
  const s = await mount();
  await s.go(`/entry?kind=receive&person=${s.ahmed.id}&due=1`);
  await waitFor(async () => expect((await amount()).value).toBe("4,500"));
  post();
  await waitFor(() => expect(s.queued()).toHaveLength(1));
  expect(s.owes().balance).toBe(0);
  await waitFor(() => expect(s.router.getSnapshot().search).toBe("?kind=receive"));
  expect((await amount()).value).toBe("");
  // The same link opened again, from another tab for example: nothing is due any more, so nothing is filled.
  await s.go(`/entry?kind=receive&person=${s.ahmed.id}&due=1`);
  expect(await screen.findByText("No dues, saved as advance")).toBeTruthy();
  expect((await amount()).value).toBe("");
});
it("asks before keeping money above the dues as an advance: Change amount posts nothing, Keep as advance posts the exact split", async () => {
  const s = await mount();
  await s.go(`/entry?kind=receive&person=${s.ahmed.id}`);
  fireEvent.change(await amount(), { target: { value: "5000" } });
  expect(await screen.findByText("Rs 500 extra, kept as advance")).toBeTruthy();
  post();
  let ask = await screen.findByRole("dialog", { name: "Keep Rs 500 as an advance?" });
  expect(ask.textContent).toMatch(/Ahmed Khan owes on \d+ \w+ \d+Rs 4,500You receiveRs 5,000AdvanceRs 500/);
  fireEvent.click(within(ask).getByRole("button", { name: "Change amount" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(s.queued()).toHaveLength(0);
  expect((await amount()).value).toMatch(/^5,?000/);
  post();
  ask = await screen.findByRole("dialog", { name: "Keep Rs 500 as an advance?" });
  fireEvent.click(within(ask).getByRole("button", { name: "Keep as advance" }));
  await waitFor(() => expect(s.queued()).toHaveLength(1));
  expect(s.owes()).toMatchObject({ receivable: 0, customerAdvance: 50000, balance: -50000 });
});
it("editing a payment asks only when it makes the extra bigger", async () => {
  const s = await mount(),
    cash = s.writes.getSnapshot()!.roleAccount("cash").id,
    id = crypto.randomUUID();
  await act(async () => {
    await s.writes.post({
      id,
      kind: "receive",
      date: "2026-12-20",
      memo: "",
      input: { money_account_id: cash, person_id: s.ahmed.id, amount: 500000 },
    });
  });
  await s.go(`/entry?edit=${id}`);
  const drawer = await screen.findByRole("dialog", { name: "Payment in" });
  expect(within(drawer).getByText("Rs 500 extra, kept as advance")).toBeTruthy();
  fireEvent.change(within(drawer).getByLabelText("Amount", { exact: true }), { target: { value: "4900" } });
  fireEvent.click(within(drawer).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(s.writes.getSnapshot()!.entries.get(id)!.amount).toBe(490000));
  await s.go(`/entry?edit=${id}`);
  const again = await screen.findByRole("dialog", { name: "Payment in" });
  fireEvent.change(within(again).getByLabelText("Amount", { exact: true }), { target: { value: "4950" } });
  fireEvent.click(within(again).getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("dialog", { name: "Keep Rs 450 as an advance?" })).toBeTruthy();
  expect(s.writes.getSnapshot()!.entries.get(id)!.amount).toBe(490000);
});
it("an edit form left open keeps the newer amount from another device and still saves the note", async () => {
  const s = await mount(),
    book = s.writes.getSnapshot()!.fork(),
    sale = [...book.entries.values()].find(e => e.memo === "Counter sale")!;
  await s.go(`/entry?edit=${sale.id}`);
  const drawer = await screen.findByRole("dialog", { name: `Sale #${sale.no}` });
  book.update(sale.id, {
    kind: "sale",
    date: sale.date,
    memo: sale.memo,
    input: { ...(sale.input as object), amount: 170000 },
  });
  const page = bookPage(book),
    changed = page.entries.find(e => e.id === sale.id)!;
  await act(async () => {
    await s.local.update(state =>
      applyPage(state, {
        ...page,
        entries: [
          {
            ...changed,
            version: Number(changed.version) + 5,
            edit_version: Number(changed.edit_version ?? changed.version) + 1,
          },
        ],
      }),
    );
  });
  expect(s.writes.getSnapshot()!.entries.get(sale.id)!.amount).toBe(170000);
  fireEvent.change(within(drawer).getByLabelText("Note"), { target: { value: "Paid by Bilal" } });
  fireEvent.click(within(drawer).getByRole("button", { name: "Save" }));
  await waitFor(() =>
    expect(toast).toHaveBeenCalledWith("Saved. Newer changes from another device were kept"),
  );
  expect(s.writes.getSnapshot()!.entries.get(sale.id)).toMatchObject({
    amount: 170000,
    memo: "Paid by Bilal",
  });
});
it("the same field changed on both devices opens the review instead of choosing one", async () => {
  const s = await mount(),
    book = s.writes.getSnapshot()!.fork(),
    sale = [...book.entries.values()].find(e => e.memo === "Counter sale")!;
  await s.go(`/entry?edit=${sale.id}`);
  const drawer = await screen.findByRole("dialog", { name: `Sale #${sale.no}` });
  book.update(sale.id, {
    kind: "sale",
    date: sale.date,
    memo: sale.memo,
    input: { ...(sale.input as object), amount: 170000 },
  });
  const page = bookPage(book),
    changed = page.entries.find(e => e.id === sale.id)!;
  await act(async () => {
    await s.local.update(state =>
      applyPage(state, {
        ...page,
        entries: [
          {
            ...changed,
            version: Number(changed.version) + 5,
            edit_version: Number(changed.edit_version ?? changed.version) + 1,
          },
        ],
      }),
    );
  });
  fireEvent.change(within(drawer).getByLabelText("Amount", { exact: true }), { target: { value: "1600" } });
  fireEvent.click(within(drawer).getByRole("button", { name: "Save" }));
  const review = await screen.findByRole("dialog", { name: "Review entry" });
  expect(within(review).getByRole("region", { name: "Your changes" }).textContent).toContain("1,600");
  expect(s.writes.getSnapshot()!.entries.get(sale.id)!.amount).toBe(170000);
});
it("a cash refund of a sale on credit keeps its customer, who cannot be swapped", async () => {
  const s = await mount(),
    b = s.writes.getSnapshot()!,
    item = [...b.items.values()][0]!,
    id = crypto.randomUUID();
  await act(async () => {
    await s.writes.post({
      id,
      kind: "sale",
      date: "2026-12-20",
      memo: "",
      input: {
        person_id: s.ahmed.id,
        money_account_id: null,
        items: [{ item_id: item.id, qtyMilli: 2000, unit_price: 24000 }],
      },
    });
  });
  await s.go(`/entry?kind=sale_return&sale=${id}`);
  const customer = (await screen.findByLabelText("Customer")) as HTMLInputElement;
  expect([customer.value, customer.readOnly]).toEqual(["Ahmed Khan", true]);
  fireEvent.click(screen.getByRole("button", { name: /^Cash/ }));
  expect((screen.getByLabelText("Customer") as HTMLInputElement).value).toBe("Ahmed Khan");
  post();
  await waitFor(() => expect(s.queued()).toHaveLength(2));
  expect([...s.writes.getSnapshot()!.entries.values()].find(e => e.kind === "sale_return")).toMatchObject({
    amount: 48000,
    input: { person_id: s.ahmed.id, sale_id: id, money_account_id: b.roleAccount("cash").id },
  });
  await waitFor(() => expect(s.router.getSnapshot().search).toBe("?kind=sale_return"));
});
it("archiving someone with a balance is stopped on the device, before anything is queued", async () => {
  const s = await mount();
  await s.go(`/people?id=${s.ahmed.id}`);
  fireEvent.pointerDown(await screen.findByRole("button", { name: "More" }), { button: 0, ctrlKey: false });
  fireEvent.click(await screen.findByRole("menuitem", { name: "Archive" }));
  await waitFor(() => expect(toast).toHaveBeenCalledWith("Settle Ahmed Khan's balance before archiving"));
  expect(s.local.getSnapshot().outbox).toHaveLength(0);
});
it("an archive offline says it is only on this device, and Show archived brings the person back into the list", async () => {
  const s = await mount(),
    id = crypto.randomUUID();
  await act(async () => {
    await s.writes.addPerson({ id, name: "Old customer", kind: "customer", phone: "" });
  });
  await s.go(`/people?id=${id}`);
  fireEvent.pointerDown(await screen.findByRole("button", { name: "More" }), { button: 0, ctrlKey: false });
  fireEvent.click(await screen.findByRole("menuitem", { name: "Archive" }));
  await waitFor(() =>
    expect(toast).toHaveBeenCalledWith("Saved on this device. Archived for everyone when it syncs"),
  );
  await s.go("/people");
  const list = await screen.findByRole("table", { name: "People" });
  expect(within(list).queryByText("Old customer")).toBeNull();
  fireEvent.click(screen.getByRole("checkbox", { name: "Show archived" }));
  expect(
    await within(await screen.findByRole("table", { name: "People" })).findByText("Old customer"),
  ).toBeTruthy();
});
it("a printed statement holds only confirmed entries, and says how many are left out", async () => {
  const s = await mount(),
    income = [...s.writes.getSnapshot()!.accounts.values()].find(a => a.code === 4010)!.id;
  await act(async () => {
    await s.writes.post({
      id: crypto.randomUUID(),
      kind: "sale",
      date: "2026-12-20",
      memo: "",
      input: { person_id: s.ahmed.id, income_account_id: income, amount: 123400 },
    });
  });
  await s.go(`/people?id=${s.ahmed.id}`);
  expect(
    await screen.findByText("Includes 1 change waiting to sync. CSV and Print leave it out"),
  ).toBeTruthy();
  const write = vi.fn();
  vi.spyOn(window, "open").mockReturnValue({
    document: { write, close() {} },
    focus() {},
    print() {},
  } as unknown as Window);
  fireEvent.click(screen.getByRole("button", { name: "Print" }));
  const html = String(write.mock.calls[0]![0]);
  expect(html).toContain("Ahmed Khan owes Rs 4,500</p>");
  expect(html).toContain("1 entry waiting to sync, not in this statement.");
  expect(html).not.toContain("1234.00");
  expect(html).toMatch(/1 Nov 2026 to \d+ \w+ \d+ · Printed \d+ \w+ \d+,? /);
  expect(s.owes().balance).toBe(573400);
});
it("a refused archive opens its own review: what, why and what to do, never an entry form", async () => {
  const s = await mount("/people");
  await s.refuse(
    { fn: "save_person", args: { p: { id: s.ahmed.id, archived: true } } },
    "has_balance",
    "Ahmed Khan still has a balance of Rs 4,500",
  );
  const review = await screen.findByRole("dialog", { name: "Not saved" });
  expect(within(review).getByRole("heading", { name: "Archive Ahmed Khan" })).toBeTruthy();
  expect(within(review).getByRole("alert").textContent).toBe("Ahmed Khan still has a balance of Rs 4,500");
  expect(within(review).queryByLabelText("Amount")).toBeNull();
  fireEvent.click(within(review).getByRole("button", { name: "Discard" }));
  await waitFor(() => expect(s.local.getSnapshot().outbox).toHaveLength(0));
  expect(s.writes.getSnapshot()!.people.get(s.ahmed.id)!.archived_at).toBeFalsy();
});
it("a new customer whose name is taken can use the one already saved, and the waiting sale moves there", async () => {
  const s = await mount("/people"),
    id = crypto.randomUUID(),
    sale = crypto.randomUUID(),
    income = [...s.writes.getSnapshot()!.accounts.values()].find(a => a.code === 4010)!.id;
  await act(async () => {
    await s.writes.addPerson({ id, name: "ahmed khan", kind: "customer", phone: "" });
    await s.writes.post({
      id: sale,
      kind: "sale",
      date: "2026-12-20",
      memo: "",
      input: { person_id: id, income_account_id: income, amount: 100000 },
    });
  });
  await act(async () => {
    await s.local.update(state => {
      const item = state.outbox.find(i => i.fn === "save_person")!;
      item.status = "rejected";
      item.error = {
        code: "name_taken",
        message: "A customer with this name already exists",
        retryable: false,
      };
    });
  });
  const review = await screen.findByRole("dialog", { name: "Not saved" });
  expect(review.textContent).toContain("1 entry waits for this and is safe on this device.");
  fireEvent.click(within(review).getByRole("button", { name: "Use the Ahmed Khan already saved" }));
  await waitFor(() =>
    expect(s.local.getSnapshot().outbox.filter(i => i.status === "rejected")).toHaveLength(0),
  );
  expect(s.owes().balance).toBe(550000);
});
it("work that is only on this device is counted, explained and never called Synced", async () => {
  const s = await mount(),
    cash = s.writes.getSnapshot()!.roleAccount("cash").id;
  await act(async () => {
    await s.writes.post({
      id: crypto.randomUUID(),
      kind: "owner_in",
      date: "2026-12-20",
      memo: "",
      input: { money_account_id: cash, amount: 100 },
    });
  });
  fireEvent.click((await screen.findAllByRole("button", { name: "Offline · 1 pending" }))[0]!);
  const details = await screen.findByRole("dialog", { name: "Waiting to sync" });
  expect(details.textContent).toContain("1 change is waiting to reach the server");
  expect(details.textContent).toMatch(/Last synced 20 Dec/);
  expect(screen.queryByText("Synced")).toBeNull();
});
it("closing the books warns about unsent work and never says closed before the server does", async () => {
  const s = await mount(),
    cash = s.writes.getSnapshot()!.roleAccount("cash").id,
    workspace = s.runtime.workspace$.getSnapshot();
  vi.spyOn(workspace.sync!, "run").mockResolvedValue(undefined);
  await act(async () => {
    await s.writes.post({
      id: crypto.randomUUID(),
      kind: "owner_in",
      date: "2026-11-20",
      memo: "",
      input: { money_account_id: cash, amount: 100 },
    });
  });
  await s.go("/settings?tab=books");
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
  act(() => {
    workspace.sync!.status.set({ state: "waiting", pending: 1, rejected: 0 });
  });
  const queued = vi.spyOn(s.writes, "write").mockResolvedValue("op-1"),
    outcome = vi.spyOn(s.writes, "outcome").mockResolvedValue("waiting");
  fireEvent.click(await screen.findByRole("button", { name: "Close books" }));
  let confirm = await screen.findByRole("dialog", { name: /^Close the books through/ });
  expect(confirm.textContent).toContain("1 change on this device has not reached the server.");
  fireEvent.click(within(confirm).getByRole("button", { name: "Confirm" }));
  await waitFor(() => expect(toast).toHaveBeenCalledWith("Not closed yet. The server has not confirmed it"));
  expect(queued).toHaveBeenCalledTimes(1);
  outcome.mockResolvedValue("done");
  fireEvent.click(await screen.findByRole("button", { name: "Close books" }));
  confirm = await screen.findByRole("dialog", { name: /^Close the books through/ });
  fireEvent.click(within(confirm).getByRole("button", { name: "Confirm" }));
  await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringMatching(/^Books closed through /)));
});
it("journal rows leave no empty cell on a phone and mark each amount Dr or Cr", async () => {
  const s = await mount();
  await s.go("/journal");
  const table = await screen.findByRole("table", { name: "Journal" });
  const line = table.querySelector("tbody tr:not(.subtotal)")!,
    sides = [...line.querySelectorAll("td[data-side]")];
  expect(sides).toHaveLength(2);
  expect(sides.filter(td => td.matches(":empty"))).toHaveLength(1);
  expect(line.querySelector("td")!.matches(":empty")).toBe(true);
});
it.each(["journal", "stock_adjust"] as const)(
  "a %s form left open keeps the newer date from another device and saves only the note",
  async kind => {
    const s = await mount(),
      b = s.writes.getSnapshot()!,
      id = crypto.randomUUID(),
      cash = b.roleAccount("cash").id,
      own = b.roleAccount("drawings").id,
      item = [...b.items.values()][0]!.id;
    const saved = b.fork();
    saved.post(
      {
        id,
        kind,
        date: "2026-12-18",
        memo: "First note",
        input:
          kind === "journal"
            ? {
                lines: [
                  { account_id: own, debit: 5000, credit: 0 },
                  { account_id: cash, debit: 0, credit: 5000 },
                ],
              }
            : { item_id: item, qtyMilli: 2000, unit_cost: 20000 },
      },
      { no: 900, created_at: "2026-12-18T09:00:00Z" },
    );
    const pull = (bump: number) =>
      act(async () => {
        const page = bookPage(saved),
          row = page.entries.find(e => e.id === id)!;
        await s.local.update(state =>
          applyPage(state, {
            ...page,
            entries: [
              {
                ...row,
                version: Number(row.version) + bump,
                edit_version: Number(row.edit_version ?? row.version) + bump,
              },
            ],
          }),
        );
      });
    await pull(0);
    await s.go(`/journal?edit=${id}`);
    const form = await screen.findByRole("dialog", { name: kind === "journal" ? /journal/i : /stock/i });
    saved.update(id, { date: "2026-12-19" });
    await pull(1);
    expect(s.writes.getSnapshot()!.entries.get(id)!.date).toBe("2026-12-19");
    fireEvent.change(within(form).getByLabelText(/^(Note|Reason)/), { target: { value: "Counted twice" } });
    fireEvent.click(within(form).getByRole("button", { name: /^(Save|Post)/ }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("Saved. Newer changes from another device were kept"),
    );
    expect(s.writes.getSnapshot()!.entries.get(id)).toMatchObject({
      date: "2026-12-19",
      memo: "Counted twice",
    });
  },
);

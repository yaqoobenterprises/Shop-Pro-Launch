// @vitest-environment jsdom
// Release 2 (27 Dec 2026): what a person sees before a refund, a payment or an old form is saved.
import "fake-indexeddb/auto";
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { App } from "../src/app/App";
import { Router } from "../src/app/router";
import { createShellRuntime } from "../src/dev/shell-runtime";
import { lowestCash } from "../src/engine/daily-reports";
import { formatMoney } from "../src/lib/money";
import { toast } from "../src/ui/Toast";
import { ItemDrawer } from "../src/app/books/ItemDrawer";
import { PersonDrawer } from "../src/app/daily/PersonDrawer";
import { DataProvider } from "../src/data/hooks";
import type { Item } from "../src/engine/types";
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
async function open() {
  Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  history.replaceState(null, "", "/dev/shell?daily=1&screen=overview");
  const runtime = await createShellRuntime();
  stops.push(() => {
    runtime.dispose();
    runtime.auth.dispose();
  });
  await waitFor(() => expect(runtime.workspace$.getSnapshot().book?.getSnapshot()).toBeTruthy());
  const { book, store } = runtime.workspace$.getSnapshot();
  return {
    runtime,
    writes: book!,
    store: store!,
    book: () => book!.getSnapshot()!,
    queued: () => store!.getSnapshot().outbox.filter(i => i.status === "queued"),
  };
}
async function mount(path: string, before?: (s: Awaited<ReturnType<typeof open>>) => Promise<unknown>) {
  const s = await open();
  await before?.(s);
  history.replaceState(null, "", path);
  const router = new Router();
  stops.push(() => router.dispose());
  render(<App runtime={s.runtime} router={router} />);
  return s;
}
const post = () => fireEvent.click(screen.getByRole("button", { name: "Post entry" }));
const rs = (p: number) => formatMoney(p, { rs: true });

it("an expense bigger than the cash in hand warns while typing and asks before saving; it is never blocked", async () => {
  const s = await mount("/entry?kind=expense"),
    low = lowestCash(s.book(), s.book().today).low,
    spend = low + 50000;
  expect(low).toBeGreaterThan(0);
  const amount = await screen.findByLabelText("Amount", { exact: true });
  fireEvent.change(amount, { target: { value: formatMoney(low) } });
  expect(screen.queryByText(/Cash would be/)).toBeNull();
  fireEvent.change(amount, { target: { value: formatMoney(spend) } });
  expect(screen.getByText(`Cash would be ${rs(-50000)}`)).toBeTruthy();
  post();
  const ask = await screen.findByRole("dialog", { name: "Cash would go below zero" });
  expect(ask.textContent).toContain(rs(low));
  expect(ask.textContent).toContain(rs(spend));
  expect(ask.textContent).toContain(rs(-50000));
  fireEvent.click(within(ask).getByRole("button", { name: "Go back" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(s.queued()).toHaveLength(0);
  post();
  fireEvent.click(
    within(await screen.findByRole("dialog", { name: "Cash would go below zero" })).getByRole("button", {
      name: "Save anyway",
    }),
  );
  await waitFor(() => expect(s.queued()).toHaveLength(1));
  expect(lowestCash(s.book(), s.book().today).low).toBe(-50000);
});

it("goods taken back without their sale show the refund, the estimated cost and the profit before saving", async () => {
  let item!: Item;
  const s = await mount("/entry?kind=sale_return&mode=items", async s => {
    const b = s.book();
    item = [...b.items.values()].find(i => b.stock(i.id).qtyMilli >= 1000)!;
    await s.writes.post({
      id: crypto.randomUUID(),
      kind: "sale",
      date: b.today,
      memo: "",
      input: {
        money_account_id: b.roleAccount("cash").id,
        items: [{ item_id: item.id, qtyMilli: 1000, unit_price: item.sale_price }],
      },
    });
  });
  fireEvent.click(await screen.findByRole("button", { name: /^Item 1/ }));
  fireEvent.click(await screen.findByRole("option", { name: new RegExp(item.name) }));
  post();
  const ask = await screen.findByRole("dialog", { name: "Take it back without the sale?" });
  expect(ask.textContent).toContain(`1 ${item.unit} ${item.name} back in stock, estimated cost`);
  expect(ask.textContent).toContain(rs(item.sale_price));
  fireEvent.click(within(ask).getByRole("button", { name: "Go back" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(s.queued()).toHaveLength(1);
  post();
  fireEvent.click(
    within(await screen.findByRole("dialog", { name: "Take it back without the sale?" })).getByRole(
      "button",
      { name: "Take it back" },
    ),
  );
  await waitFor(() => expect(s.queued()).toHaveLength(2));
});

it("an item form left open shows both prices when another device changed it, and nothing is overwritten", async () => {
  const s = await open(),
    item = [...s.book().items.values()][0]!,
    closed = vi.fn();
  render(
    <DataProvider runtime={s.runtime}>
      <ItemDrawer item={item} onClose={closed} />
    </DataProvider>,
  );
  await act(async () => {
    await s.store.update(state => {
      state.items = state.items.map(i =>
        i.id === item.id ? { ...i, sale_price: 12300, version: i.version + 1 } : i,
      );
    });
  });
  fireEvent.change(screen.getByLabelText("Sale price"), { target: { value: "150" } });
  fireEvent.click(screen.getByRole("button", { name: "Save item" }));
  const review = await screen.findByRole("dialog", { name: "Not saved" });
  expect(within(review).getByRole("alert").textContent).toBe(`${item.name} was changed on another device`);
  expect(within(review).getAllByRole("row").at(-1)!.textContent).toBe(`Sale price${rs(12300)}${rs(15000)}`);
  expect(s.book().items.get(item.id)!.sale_price).toBe(12300);
  fireEvent.click(within(review).getByRole("button", { name: "Save mine" }));
  await waitFor(() => expect(closed).toHaveBeenCalled());
  expect(s.book().items.get(item.id)!.sale_price).toBe(15000);
});

it("a customer form left open keeps a newer phone number and saves only the note", async () => {
  const s = await open(),
    person = [...s.book().people.values()].find(p => p.kind === "customer")!,
    closed = vi.fn();
  render(
    <DataProvider runtime={s.runtime}>
      <PersonDrawer person={person} onClose={closed} />
    </DataProvider>,
  );
  await act(async () => {
    await s.store.update(state => {
      state.people = state.people.map(p =>
        p.id === person.id ? { ...p, phone: "0300 1234567", version: p.version + 1 } : p,
      );
    });
  });
  fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Pays on Fridays" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(closed).toHaveBeenCalled());
  expect(s.book().people.get(person.id)).toMatchObject({ phone: "0300 1234567", note: "Pays on Fridays" });
});

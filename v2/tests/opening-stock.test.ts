import "fake-indexeddb/auto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { BookStore, applyPage } from "../src/data/book-store";
import { openLocalStore } from "../src/data/store";
import { Sync } from "../src/data/sync";
import { ordered } from "../src/data/outbox";
import { bookPage, sampleBook } from "../src/dev/daily-fixture";
import { profitAndLoss, stockOnHand } from "../src/engine/reports";
import { balanceSheetReport, openingStockValue } from "../src/engine/books-reports";
import { inputFromSql, object } from "../src/engine/validation";
import type { Draft } from "../src/engine/types";
import { canAddOpeningStock, openingStockDraft } from "../src/app/books/OpeningStock";
import { describeEntry } from "../src/app/describe";
import type { Transport } from "../src/data/types";
import { DAY, fixture, report, rpc, uid, type Fixture } from "./fixture";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const fn of cleanups.splice(0).reverse()) fn();
});
async function sandbox() {
  const remote = sampleBook(true),
    user = crypto.randomUUID(),
    namespace = `opening-${crypto.randomUUID()}`;
  const local = await openLocalStore(user, remote.organization.id, namespace);
  cleanups.push(() => local.close());
  await local.update(s => applyPage(s, bookPage(remote)));
  const store = new BookStore(
    local,
    () => {},
    () => false,
  );
  cleanups.push(() => store.dispose());
  const income = [...remote.accounts.values()].find(a => a.code === 4010)!.id;
  return { remote, user, namespace, local, store, income };
}
const today = "2026-12-20",
  month = { from: "2026-12-01", to: today };

describe("opening stock in the app (engine and device queue)", () => {
  it("2.5 at Rs 120 posts Dr Inventory 30000, Cr Capital 30000, leaves profit unchanged and the balance sheet balanced", async () => {
    const s = await sandbox(),
      id = crypto.randomUUID();
    // A real sale first, so "profit unchanged" is checked against a non-zero profit.
    await s.store.post({
      id: crypto.randomUUID(),
      kind: "sale",
      date: today,
      memo: "",
      input: {
        amount: 155000,
        income_account_id: s.income,
        money_account_id: s.remote.roleAccount("cash").id,
      },
    });
    const before = profitAndLoss(s.store.getSnapshot()!, month.from, month.to),
      sheetBefore = balanceSheetReport(s.store.getSnapshot()!, today);
    const opening = openingStockDraft(crypto.randomUUID(), id, "2.5", "120", today)!;
    expect(opening.input).toEqual({ item_id: id, qtyMilli: 2500, unit_cost: 12000 });
    expect(openingStockValue(2500, 12000)).toBe(30000);
    await s.store.addItem(
      { id, name: "Rice 1 kg", unit: "kg", sale_price: 15000, income_account_id: s.income },
      opening,
    );
    const book = s.store.getSnapshot()!,
      lines = book.lines.get(opening.id)!;
    expect(
      lines.map(l => [book.accounts.get(l.account_id)!.role, l.debit, l.credit, l.item_id, l.qtyMilli]),
    ).toEqual([
      ["inventory", 30000, 0, id, 2500],
      ["capital", 0, 30000, null, null],
    ]);
    const after = profitAndLoss(book, month.from, month.to);
    const net = (rows: typeof after) =>
      rows.reduce((n, r) => n + (r.type === "income" ? r.amount : -r.amount), 0);
    expect(net(after)).toBe(net(before));
    expect(net(after)).toBe(155000);
    expect(after).toEqual(before);
    const stock = stockOnHand(book, today).find(r => r.item_id === id)!;
    expect(stock).toMatchObject({ qty: "2.500", value: 30000 });
    expect(Number(stock.unit_cost)).toBe(12000);
    const sheet = balanceSheetReport(book, today);
    expect(sheet.difference).toBe(0);
    expect(sheet.assetTotal).toBe(sheetBefore.assetTotal + 30000);
    expect(sheet.profit).toBe(sheetBefore.profit);
    expect(describeEntry(book, book.entries.get(opening.id)!).title).toBe("Opening stock · Rice 1 kg");
  });
  it("adding an item with opening stock offline queues the item then the opening, survives a reload and syncs in order", async () => {
    const s = await sandbox(),
      id = crypto.randomUUID(),
      opening = openingStockDraft(crypto.randomUUID(), id, "2.5", "120", today)!;
    await s.store.addItem(
      { id, name: "Sugar", unit: "kg", sale_price: 16000, income_account_id: s.income },
      opening,
    );
    await s.store.addItem(
      { id, name: "Sugar", unit: "kg", sale_price: 16000, income_account_id: s.income },
      opening,
    );
    expect(ordered(s.local.getSnapshot().outbox).map(i => i.fn)).toEqual(["save_item", "post_entry"]);
    s.store.dispose();
    s.local.close();
    const reopened = await openLocalStore(s.user, s.remote.organization.id, s.namespace);
    cleanups.push(() => reopened.close());
    const books = new BookStore(
      reopened,
      () => {},
      () => false,
    );
    cleanups.push(() => books.dispose());
    expect(books.getSnapshot()!.items.get(id)?.name).toBe("Sugar");
    expect(books.getSnapshot()!.entries.get(opening.id)).toMatchObject({
      amount: 30000,
      pending: true,
      no: null,
    });
    const calls: string[] = [];
    const transport: Transport = {
      async rpc<T>(fn: string, args: Record<string, unknown>) {
        calls.push(fn);
        const p = object(args.p);
        if (fn === "save_item") {
          const row = {
            id: p.id,
            org_id: s.remote.organization.id,
            name: p.name,
            unit: p.unit,
            sku: null,
            sale_price: p.sale_price,
            note: null,
            photo_path: null,
            income_account_id: p.income_account_id,
            archived_at: null,
            version: 1,
            created_at: "2026-12-20T09:00:00Z",
            updated_at: "2026-12-20T09:00:00Z",
          };
          (s.remote.items as Map<string, unknown>).set(String(p.id), row);
          return row as T;
        }
        if (fn === "post_entry") {
          s.remote.post({ ...p, input: inputFromSql(p.input) } as unknown as Draft, {
            no: 33,
            created_at: "2026-12-20T09:00:01Z",
          });
          return bookPage(s.remote).entries.find(e => e.id === p.id) as T;
        }
        return bookPage(s.remote) as T;
      },
      async entry() {
        return null;
      },
    };
    const sync = new Sync(reopened, transport, { online: () => true });
    cleanups.push(() => sync.stop());
    await sync.run();
    expect(calls.filter(fn => fn !== "pull_changes").slice(0, 2)).toEqual(["save_item", "post_entry"]);
    expect(reopened.getSnapshot().outbox).toHaveLength(0);
    expect(books.getSnapshot()!.entries.get(opening.id)).toMatchObject({
      no: 33,
      pending: false,
      amount: 30000,
    });
    expect(books.getSnapshot()!.items.get(id)?.name).toBe("Sugar");
  });
  it("Add opening stock is offered only while the item has no entries", async () => {
    const s = await sandbox(),
      id = crypto.randomUUID();
    await s.store.addItem({ id, name: "Tea", unit: "pcs", sale_price: 5000, income_account_id: s.income });
    expect(canAddOpeningStock(s.store.getSnapshot()!, id)).toBe(true);
    await s.store.post(openingStockDraft(crypto.randomUUID(), id, "3", "40", today)!);
    expect(canAddOpeningStock(s.store.getSnapshot()!, id)).toBe(false);
  });
  it("rejects zero or bad quantities and opening stock for another item, queuing nothing", async () => {
    const s = await sandbox(),
      id = crypto.randomUUID();
    expect(openingStockDraft("x", id, "", "120", today)).toBeNull();
    expect(() => openingStockDraft("x", id, "0", "120", today)).toThrow("Opening stock must be more than 0");
    expect(() => openingStockDraft("x", id, "1.2345", "120", today)).toThrow("at most 3 decimals");
    await expect(
      s.store.addItem(
        { id, name: "Wrong", unit: "pcs", sale_price: 0 },
        openingStockDraft(crypto.randomUUID(), crypto.randomUUID(), "1", "10", today)!,
      ),
    ).rejects.toThrow("Opening stock must be for this item");
    expect(s.local.getSnapshot().outbox).toHaveLength(0);
  });
});

describe("opening stock in the database", () => {
  let f: Fixture;
  beforeAll(async () => {
    f = await fixture();
  });
  afterAll(async () => {
    await f?.db.close();
  });
  it("posts Dr Inventory 30000 and Cr Capital 30000, profit unchanged, stock 2.5 at Rs 120, books balanced", async () => {
    const item = (
      await rpc<{ id: string }>(f.db, "save_item", f.org, {
        id: uid(),
        name: "Opening rice",
        income_account_id: f.byCode[4010],
      })
    ).id;
    const before = await report(f.db, "profit_and_loss", f.org, DAY, DAY);
    const e = await f.post("opening", { item_id: item, qty: 2.5, unit_cost: 12000 });
    expect(await f.lines(e.id)).toEqual([
      [1200, 30000, 0, null, item, "2.500"],
      [3000, 0, 30000, null, null, null],
    ]);
    expect(await report(f.db, "profit_and_loss", f.org, DAY, DAY)).toEqual(before);
    expect((await report(f.db, "stock_on_hand", f.org, DAY)).find(r => r.item_id === item)).toMatchObject({
      qty: "2.500",
      value: 30000,
    });
    const balances = await report(f.db, "account_balances", f.org, DAY);
    expect(balances.reduce((n, a) => n + Number(a.debit ?? 0) - Number(a.credit ?? 0), 0)).toBe(0);
  });
});

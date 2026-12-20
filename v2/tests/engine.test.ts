import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixture, uid, type Fixture } from "./fixture";
import { engineRows } from "./engine-fixture";
import { Book, type BookRows } from "../src/engine/book";
import { derive } from "../src/engine/derive";
import type { Entry, Item } from "../src/engine/types";
import {
  accountBalances,
  ageing,
  ledger,
  stockCard,
} from "../src/engine/reports";

describe("provisional book mutations and indexed balances", () => {
  let f: Fixture, rows: BookRows;
  beforeAll(async () => {
    f = await fixture();
    rows = await engineRows(f);
  });
  afterAll(async () => {
    await f?.db.close();
  });
  const fresh = () =>
    new Book(rows, {
      today: "2020-12-31",
      now: () => "2020-07-01T00:00:00.000Z",
    });
  const sale = (book: Book, date = "2020-06-15", person = f.people.customer!) =>
    book.post({
      id: uid(),
      kind: "sale",
      date,
      input: {
        amount: 100,
        income_account_id: f.byCode[4010],
        person_id: person,
      },
    });
  it("splits advances and dues again after backdated date/person edits, delete and restore", () => {
    const b = fresh(),
      s = sale(b);
    const r = b.post({
      id: uid(),
      kind: "receive",
      date: "2020-06-16",
      input: {
        amount: 150,
        money_account_id: f.byRole.cash,
        person_id: f.people.customer,
      },
    });
    expect(
      b.lines
        .get(r.id)!
        .filter((l) => l.person_id)
        .map((l) => l.credit),
    ).toEqual([100, 50]);
    b.update(r.id, { date: "2020-06-14" });
    expect(
      b.lines
        .get(s.id)!
        .filter((l) => l.person_id)
        .map((l) => [l.account_id, l.debit]),
    ).toEqual([[f.byRole.customer_advance, 100]]);
    expect(b.balance(f.byRole.customer_advance!, f.people.customer!)).toBe(-50);
    b.remove(s.id);
    expect(b.balance(f.byRole.customer_advance!, f.people.customer!)).toBe(
      -150,
    );
    b.restore(s.id);
    expect(b.balance(f.byRole.customer_advance!, f.people.customer!)).toBe(-50);
    b.update(s.id, {
      input: {
        amount: 120,
        income_account_id: f.byCode[4010],
        money_account_id: f.byRole.cash,
      },
    });
    expect(b.balance(f.byRole.customer_advance!, f.people.customer!)).toBe(
      -150,
    );
    expect(b.entries.get(s.id)!.pending).toBe(true);
  });
  it("groups a journal's control lines before the running balance check and rolls back all chains", () => {
    const b = fresh(),
      s = sale(b),
      before = accountBalances(b, "2020-12-31"),
      oldLines = structuredClone([...b.lines]);
    const j = b.post({
      id: uid(),
      kind: "journal",
      date: "2020-06-16",
      input: {
        lines: [
          {
            account_id: f.byRole.receivable,
            person_id: f.people.customer,
            debit: 0,
            credit: 110,
          },
          {
            account_id: f.byRole.receivable,
            person_id: f.people.customer,
            debit: 110,
            credit: 0,
          },
        ],
      },
    });
    expect(b.entries.has(j.id)).toBe(true);
    b.remove(j.id);
    const state = structuredClone([...b.entries]),
      lines = structuredClone([...b.lines]);
    expect(() =>
      b.update(s.id, {
        input: {
          amount: 1,
          income_account_id: f.byCode[4010],
          person_id: f.people.supplier,
        },
      }),
    ).toThrow();
    expect([...b.entries]).toEqual(state);
    expect([...b.lines]).toEqual(lines);
    expect(accountBalances(b, "2020-12-31")).toEqual(before);
    expect(oldLines[0]![1]).toEqual(b.lines.get(s.id));
  });
  it("orders numbered entries first, then pending entries by creation time", () => {
    const b = fresh();
    const first = b.post(
      {
        id: uid(),
        kind: "sale",
        date: "2020-06-15",
        input: {
          amount: 100,
          income_account_id: f.byCode[4010],
          person_id: f.people.customer,
        },
      },
      { no: 3, created_at: "2020-06-16T00:00:00Z" },
    );
    const last = b.post({
      id: uid(),
      kind: "receive",
      date: first.date,
      created_at: "2020-06-17T00:00:00Z",
      input: {
        amount: 200,
        money_account_id: f.byRole.cash,
        person_id: f.people.customer,
      },
    });
    const middle = b.post({
      id: uid(),
      kind: "receive",
      date: first.date,
      created_at: "2020-06-16T00:00:00Z",
      input: {
        amount: 50,
        money_account_id: f.byRole.cash,
        person_id: f.people.customer,
      },
    });
    expect(first.no).toBe(3);
    expect(last.no).toBeNull();
    expect(
      b.lines
        .get(last.id)!
        .filter((l) => l.person_id)
        .map((l) => l.credit),
    ).toEqual([50, 150]);
    expect(
      ledger(b, null, f.people.customer!, first.date, first.date)
        .slice(1)
        .map((l) => l.entry_id),
    ).toEqual([first.id, middle.id, last.id, last.id]);
  });
  it("loads synced lines with an existing pending entry and adds an offline mutation", () => {
    const b = fresh();
    const seed = b.post(
      {
        id: uid(),
        kind: "owner_in",
        date: "2020-01-01",
        input: { amount: 1000, money_account_id: f.byRole.cash },
      },
      { no: 1, created_at: "2020-01-01T00:00:00Z" },
    );
    sale(b, "2020-01-02");
    const entries = [...b.entries.values()].map((e) =>
      e.id === seed.id ? { ...e, pending: false } : e,
    );
    const synced = new Book(
      { ...rows, entries, lines: [...b.lines.values()].flat() },
      { today: "2020-12-31" },
    );
    expect(accountBalances(synced, "2020-12-31")).toEqual(
      accountBalances(b, "2020-12-31"),
    );
    const received = synced.post({
      id: uid(),
      kind: "receive",
      date: "2020-01-03",
      input: {
        amount: 100,
        money_account_id: f.byRole.cash,
        person_id: f.people.customer,
      },
    });
    expect(received.no).toBeNull();
    expect(received.pending).toBe(true);
    expect(synced.balance(f.byRole.receivable!, f.people.customer!)).toBe(0);
    expect(synced.balance(f.byRole.cash!)).toBe(1100);
    expect(synced.entries.get(seed.id)!.pending).toBe(false);
  });
  it("includes earlier lines of repeated items in one entry's costs", () => {
    const b = fresh();
    b.post({
      id: uid(),
      kind: "purchase",
      date: "2020-06-15",
      input: {
        items: [
          { item_id: f.item, qtyMilli: 1000, unit_cost: 1 },
          { item_id: f.item, qtyMilli: 2000, unit_cost: 0 },
        ],
        money_account_id: f.byRole.cash,
      },
    });
    const e = b.post({
      id: uid(),
      kind: "sale",
      date: "2020-06-16",
      input: {
        items: [
          { item_id: f.item, qtyMilli: 1500, unit_price: 2 },
          { item_id: f.item, qtyMilli: 1500, unit_price: 2 },
        ],
        money_account_id: f.byRole.cash,
      },
    });
    expect(
      b.lines
        .get(e.id)!
        .filter((l) => l.item_id)
        .map((l) => l.credit),
    ).toEqual([1, 0]);
    expect(b.stock(f.item)).toMatchObject({ qtyMilli: 0, value: 0 });
    const recalculated = derive(b, e);
    expect(recalculated.amount).toBe(e.amount);
    expect(recalculated.lines).toEqual(b.lines.get(e.id));
    expect(derive(b, { ...e, kind: "close" }).amount).toBe(e.amount);
  });
  it("locks all four mutations, rejects conflicts/kind changes, reopens and handles missing entries", () => {
    const b = fresh(),
      s = sale(b);
    expect(() => b.update(s.id, { version: 999 })).toThrow(
      expect.objectContaining({ code: "conflict" }),
    );
    expect(() => b.update(s.id, { kind: "purchase" })).toThrow(
      expect.objectContaining({ code: "kind" }),
    );
    const c = b.close(s.date, uid());
    for (const action of [
      () => sale(b),
      () => b.update(s.id, {}),
      () => b.remove(s.id),
    ])
      expect(action).toThrow(expect.objectContaining({ code: "date_locked" }));
    expect(() => b.update(c.id, {})).toThrow(
      expect.objectContaining({ code: "locked" }),
    );
    b.reopen();
    b.remove(s.id);
    b.close(s.date, uid());
    expect(() => b.restore(s.id)).toThrow(
      expect.objectContaining({ code: "date_locked" }),
    );
    b.reopen();
    b.restore(s.id);
    expect(() => b.reopen()).toThrow(
      expect.objectContaining({ code: "not_closed" }),
    );
    for (const action of [
      () => b.update(uid(), {}),
      () => b.remove(uid()),
      () => b.restore(uid()),
    ])
      expect(action).toThrow(expect.objectContaining({ code: "not_found" }));
  });
  it("rolls back a mutation after rebuilding dependent journals and allows existing archived references", () => {
    const b = fresh();
    const opening = b.post({
      id: uid(),
      kind: "opening",
      date: "2020-01-01",
      input: {
        account_id: f.byRole.receivable,
        person_id: f.people.customer,
        amount: 100,
      },
    });
    b.post({
      id: uid(),
      kind: "journal",
      date: "2020-01-02",
      input: {
        lines: [
          { account_id: f.byRole.cash, debit: 100, credit: 0 },
          {
            account_id: f.byRole.receivable,
            person_id: f.people.customer,
            debit: 0,
            credit: 100,
          },
        ],
      },
    });
    const entries = structuredClone([...b.entries]),
      lines = structuredClone([...b.lines]),
      balances = accountBalances(b, "2020-12-31");
    expect(() => b.remove(opening.id)).toThrow(
      expect.objectContaining({ code: "below_zero" }),
    );
    expect([...b.entries]).toEqual(entries);
    expect([...b.lines]).toEqual(lines);
    expect(accountBalances(b, "2020-12-31")).toEqual(balances);
    const e = sale(b);
    const a = b.accounts.get(f.byCode[4010]!)!;
    b.accounts.set(a.id, { ...a, archived_at: "2020-06-17T00:00:00Z" });
    expect(
      b.update(e.id, {
        input: {
          amount: 200,
          income_account_id: a.id,
          person_id: f.people.customer,
        },
      }).amount,
    ).toBe(200);
    expect(() => sale(b)).toThrow(
      expect.objectContaining({ code: "archived" }),
    );
  });
  it("keeps originals and results isolated, detects missing setup, and checks report arguments", () => {
    const b = fresh(),
      e = sale(b);
    e.amount = 999;
    expect(b.entries.get(e.id)!.amount).toBe(100);
    expect(rows.entries).toBeUndefined();
    const empty = new Book({ ...rows, accounts: [] }, { today: "2020-12-31" });
    expect(() => empty.roleAccount("cash")).toThrow(
      expect.objectContaining({ code: "setup" }),
    );
    expect(() => ledger(b, uid(), null, "2020-01-01", "2020-12-31")).toThrow(
      expect.objectContaining({ code: "account" }),
    );
    expect(() => ledger(b, null, null, "2020-01-01", "2020-12-31")).toThrow(
      expect.objectContaining({ code: "person" }),
    );
    expect(() => ledger(b, null, uid(), "2020-01-01", "2020-12-31")).toThrow(
      expect.objectContaining({ code: "person" }),
    );
    expect(() => ageing(b, "cash", "2020-12-31")).toThrow(
      expect.objectContaining({ code: "account" }),
    );
    expect(() => stockCard(b, uid(), "2020-01-01", "2020-12-31")).toThrow(
      expect.objectContaining({ code: "item" }),
    );
  });
  it("backdated stock edits in a 20,000-entry book complete within 50 ms", () => {
    const items: Item[] = Array.from({ length: 100 }, (_, i) => ({
      ...rows.items[0]!,
      id: `10000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
      name: `Item ${i}`,
    }));
    const entries: Entry[] = Array.from({ length: 20000 }, (_, i) => {
      const item = items[Math.floor(i / 2) % 100]!;
      return {
        id: `20000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
        org_id: rows.organization.id,
        no: i + 1,
        date: "2020-06-15",
        kind: i % 2 ? "sale" : "purchase",
        memo: "",
        input: {
          items: [
            {
              item_id: item.id,
              qtyMilli: i % 2 ? 500 : 1000,
              [i % 2 ? "unit_price" : "unit_cost"]: 100,
            },
          ],
          money_account_id: f.byRole.cash,
        },
        person_id: null,
        person_ids: [],
        item_ids: [item.id],
        amount: 0,
        device_id: null,
        created_by: null,
        created_at: "2020-06-15T00:00:00Z",
        updated_at: "2020-06-15T00:00:00Z",
        version: 1,
        edit_version: 1,
        deleted_at: null,
        pending: false,
      };
    });
    const b = new Book({ ...rows, items, entries }, { today: "2020-12-31" });
    const edit = (n: number) =>
      b.update(entries[0]!.id, {
        date: "2020-01-01",
        input: {
          items: [{ item_id: items[0]!.id, qtyMilli: 1000, unit_cost: n }],
          money_account_id: f.byRole.cash,
        },
      });
    for (let i = 0; i < 5; i++) edit(100 + i); // Warm the Node JIT before measuring.
    const times: number[] = [];
    for (let i = 0; i < 5; i++) {
      const start = performance.now();
      edit(111 + i);
      times.push(performance.now() - start);
    }
    console.info(
      `20,000 entries, 200 dependent stock entries, backdated edit ms: ${times.map((t) => t.toFixed(2)).join(", ")}`,
    );
    expect(Math.max(...times)).toBeLessThanOrEqual(50);
    expect(b.entries.size).toBe(20000);
    expect(b.stock(items[0]!.id).qtyMilli).toBe(50000);
  }, 30000);
});

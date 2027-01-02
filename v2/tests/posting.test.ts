import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DAY, fixture, rpc, report, uid, type Fixture } from "./fixture";

describe("posting kinds: exact paisa and stock quantities", () => {
  let f: Fixture;
  beforeAll(async () => {
    f = await fixture();
  });
  afterAll(async () => {
    await f?.db.close();
  });
  const l = (
    code: number,
    dr: number,
    cr: number,
    person: string | null = null,
    item: string | null = null,
    qty: string | null = null,
  ) => [code, dr, cr, person, item, qty];

  it("owner_in posts cash against capital", async () => {
    const e = await f.post("owner_in", { amount: 100001, money_account_id: f.byRole.cash });
    expect(await f.lines(e.id)).toEqual([l(1000, 100001, 0), l(3000, 0, 100001)]);
  });
  it("owner_out posts drawings against cash", async () => {
    const e = await f.post("owner_out", { amount: 1001, money_account_id: f.byRole.cash });
    expect(await f.lines(e.id)).toEqual([l(1000, 0, 1001), l(3100, 1001, 0)]);
  });
  it("loan_in credits the lender control account", async () => {
    const e = await f.post("loan_in", {
      amount: 20001,
      money_account_id: f.byRole.cash,
      person_id: f.people.lender,
    });
    expect(await f.lines(e.id)).toEqual([l(1000, 20001, 0), l(2200, 0, 20001, f.people.lender)]);
  });
  it("loan_out debits the lender control account", async () => {
    const e = await f.post("loan_out", {
      amount: 5001,
      money_account_id: f.byRole.cash,
      person_id: f.people.lender,
    });
    expect(await f.lines(e.id)).toEqual([l(1000, 0, 5001), l(2200, 5001, 0, f.people.lender)]);
  });
  it("transfer debits the destination and credits the source", async () => {
    const e = await f.post("transfer", {
      amount: 7001,
      from_account_id: f.byRole.cash,
      to_account_id: f.byCode[1010],
    });
    expect(await f.lines(e.id)).toEqual([l(1000, 0, 7001), l(1010, 7001, 0)]);
  });
  it("opening uses account normal, explicit credit and stock/capital", async () => {
    const e = await f.post("opening", {
      account_id: f.byRole.receivable,
      person_id: f.people.customer,
      amount: 4001,
    });
    expect(await f.lines(e.id)).toEqual([l(1100, 4001, 0, f.people.customer), l(3000, 0, 4001)]);
    const cr = await f.post("opening", { account_id: f.byRole.cash, amount: 101, side: "cr" });
    expect(await f.lines(cr.id)).toEqual([l(1000, 0, 101), l(3000, 101, 0)]);
    const stock = await f.post("opening", { item_id: f.item, qty: 2, unit_cost: 10001 });
    expect(await f.lines(stock.id)).toEqual([l(1200, 20002, 0, null, f.item, "2.000"), l(3000, 0, 20002)]);
  });
  it("purchase adds inventory at rounded half-away cost", async () => {
    const e = await f.post("purchase", {
      items: [{ item_id: f.item, qty: 0.5, unit_cost: 1 }],
      money_account_id: f.byRole.cash,
    });
    expect(await f.lines(e.id)).toEqual([l(1000, 0, 1), l(1200, 1, 0, null, f.item, "0.500")]);
  });
  it("sale combines item revenue and additional income, with inventory cost", async () => {
    const e = await f.post("sale", {
      items: [{ item_id: f.item, qty: 0.5, unit_price: 30001 }],
      amount: 333,
      income_account_id: f.byCode[4020],
      money_account_id: f.byRole.cash,
    });
    expect(await f.lines(e.id)).toEqual([
      l(1000, 15334, 0),
      l(1200, 0, 4001, null, f.item, "-0.500"),
      l(4010, 0, 15001),
      l(4020, 0, 333),
      l(5000, 4001, 0),
    ]);
    expect(e.amount).toBe(15334);
  });
  it("expense debits an ordinary expense category", async () => {
    const e = await f.post("expense", {
      amount: 10101,
      expense_account_id: f.byCode[5020],
      money_account_id: f.byRole.cash,
    });
    expect(await f.lines(e.id)).toEqual([l(1000, 0, 10101), l(5020, 10101, 0)]);
  });
  it("receive settles dues then credits advance", async () => {
    const e = await f.post("receive", {
      amount: 5001,
      money_account_id: f.byRole.cash,
      person_id: f.people.customer,
    });
    expect(await f.lines(e.id)).toEqual([
      l(1000, 5001, 0),
      l(1100, 0, 4001, f.people.customer),
      l(2150, 0, 1000, f.people.customer),
    ]);
  });
  it("pay without dues creates a supplier advance", async () => {
    const e = await f.post("pay", {
      amount: 20001,
      money_account_id: f.byRole.cash,
      person_id: f.people.supplier,
    });
    expect(await f.lines(e.id)).toEqual([l(1000, 0, 20001), l(1150, 20001, 0, f.people.supplier)]);
  });
  it("stock_adjust gains and losses use perpetual cost, including zero-value movements", async () => {
    const gain = await f.post("stock_adjust", { item_id: f.item, qty: 1, unit_cost: 7000 });
    expect(await f.lines(gain.id)).toEqual([l(1200, 7000, 0, null, f.item, "1.000"), l(5000, 0, 7000)]);
    const loss = await f.post("stock_adjust", { item_id: f.item, qty: -3 });
    expect(await f.lines(loss.id)).toEqual([l(1200, 0, 23002, null, f.item, "-3.000"), l(5000, 23002, 0)]);
    const free = await f.post("stock_adjust", { item_id: f.item, qty: 1, unit_cost: 0 });
    expect(await f.lines(free.id)).toEqual([l(1200, 0, 0, null, f.item, "1.000")]);
  });
  it("journal preserves exact sides and validates control persons", async () => {
    const e = await f.post("journal", {
      lines: [
        { account_id: f.byRole.cash, debit: 101, credit: 0 },
        { account_id: f.byCode[4010], debit: 0, credit: 101 },
      ],
    });
    expect(await f.lines(e.id)).toEqual([l(1000, 101, 0), l(4010, 0, 101)]);
  });
  it("close zeroes every income/expense account and posts the exact net to profit", async () => {
    const before = await f.balances();
    const expected = before
      .filter(a => ["income", "expense"].includes(a.type) && Number(a.debit) !== Number(a.credit))
      .map(a =>
        l(
          a.code,
          Math.max(0, Number(a.credit) - Number(a.debit)),
          Math.max(0, Number(a.debit) - Number(a.credit)),
        ),
      );
    const net = before
      .filter(a => ["income", "expense"].includes(a.type))
      .reduce((s, a) => s + Number(a.credit) - Number(a.debit), 0);
    if (net) expected.push(l(3200, Math.max(0, -net), Math.max(0, net)));
    expected.sort((a, b) => Number(a[0]) - Number(b[0]));
    const e = await rpc(f.db, "close_books", f.org, DAY, uid());
    expect(await f.lines(e.id)).toEqual(expected);
    expect(
      (await f.balances()).filter(a => ["income", "expense"].includes(a.type)).every(a => a.balance === 0),
    ).toBe(true);
  });
});

describe("settlement, inventory and rebuild recovery", () => {
  let f: Fixture;
  beforeAll(async () => {
    f = await fixture();
  });
  afterAll(async () => {
    await f?.db.close();
  });
  it("customer advances are used first, then receipts settle debt before new advances", async () => {
    const customer = (
      await rpc(f.db, "save_person", f.org, { id: uid(), kind: "customer", name: "Advance customer" })
    ).id;
    await f.post("receive", { amount: 3000, person_id: customer, money_account_id: f.byRole.cash });
    const sale = await f.post("sale", {
      amount: 5000,
      income_account_id: f.byCode[4010],
      person_id: customer,
    });
    expect(await f.lines(sale.id)).toEqual([
      [1100, 2000, 0, customer, null, null],
      [2150, 3000, 0, customer, null, null],
      [4010, 0, 5000, null, null, null],
    ]);
    const receipt = await f.post("receive", {
      amount: 2500,
      person_id: customer,
      money_account_id: f.byRole.cash,
    });
    expect(await f.lines(receipt.id)).toEqual([
      [1000, 2500, 0, null, null, null],
      [1100, 0, 2000, customer, null, null],
      [2150, 0, 500, customer, null, null],
    ]);
  });
  it("supplier advances offset purchase and expense; payment settles payable then advances", async () => {
    const supplier = f.people.supplier;
    await f.post("pay", { amount: 3000, person_id: supplier, money_account_id: f.byRole.cash });
    const purchase = await f.post("purchase", {
      items: [{ item_id: f.item, qty: 1, unit_cost: 5000 }],
      person_id: supplier,
    });
    expect(await f.lines(purchase.id)).toEqual([
      [1150, 0, 3000, supplier, null, null],
      [1200, 5000, 0, null, f.item, "1.000"],
      [2100, 0, 2000, supplier, null, null],
    ]);
    const payment = await f.post("pay", {
      amount: 2500,
      person_id: supplier,
      money_account_id: f.byRole.cash,
    });
    expect(await f.lines(payment.id)).toEqual([
      [1000, 0, 2500, null, null, null],
      [1150, 500, 0, supplier, null, null],
      [2100, 2000, 0, supplier, null, null],
    ]);
    const expense = await f.post("expense", {
      amount: 700,
      expense_account_id: f.byCode[5020],
      person_id: supplier,
    });
    expect(await f.lines(expense.id)).toEqual([
      [1150, 0, 500, supplier, null, null],
      [2100, 0, 200, supplier, null, null],
      [5020, 700, 0, null, null, null],
    ]);
  });
  it("weighted average sells 15 at 172500 and clears the exact remaining 57500", async () => {
    const item = (
      await rpc(f.db, "save_item", f.org, {
        id: uid(),
        name: "Average item",
        income_account_id: f.byCode[4010],
      })
    ).id;
    await f.post("purchase", {
      items: [{ item_id: item, qty: 10, unit_cost: 10000 }],
      money_account_id: f.byRole.cash,
    });
    await f.post("purchase", {
      items: [{ item_id: item, qty: 10, unit_cost: 13000 }],
      money_account_id: f.byRole.cash,
    });
    const sale = await f.post("sale", {
      items: [{ item_id: item, qty: 15, unit_price: 20000 }],
      money_account_id: f.byRole.cash,
    });
    expect((await f.lines(sale.id)).find(l => l[0] === 5000)).toEqual([5000, 172500, 0, null, null, null]);
    const rest = await f.post("sale", {
      items: [{ item_id: item, qty: 5, unit_price: 20000 }],
      money_account_id: f.byRole.cash,
    });
    expect((await f.lines(rest.id)).find(l => l[0] === 5000)).toEqual([5000, 57500, 0, null, null, null]);
    const stock = (await report(f.db, "stock_on_hand", f.org, DAY)).find(i => i.item_id === item)!;
    expect([stock.qty, stock.value]).toEqual(["0.000", 0]);
    // Audit F-001: selling beyond stock is refused, so stock never goes negative with a guessed cost.
    await expect(
      f.post("sale", {
        items: [{ item_id: item, qty: 2, unit_price: 20000 }],
        money_account_id: f.byRole.cash,
      }),
    ).rejects.toThrow(/Not enough Average item in stock/);
    expect((await report(f.db, "stock_on_hand", f.org, DAY)).find(i => i.item_id === item)!.qty).toBe(
      "0.000",
    );
  });
  it("a never-stocked item cannot be sold (audit F-001)", async () => {
    const item = (
      await rpc(f.db, "save_item", f.org, { id: uid(), name: "No stock", income_account_id: f.byCode[4010] })
    ).id;
    await expect(
      f.post("sale", {
        items: [{ item_id: item, qty: 1, unit_price: 555 }],
        money_account_id: f.byRole.cash,
      }),
    ).rejects.toThrow(/Not enough No stock in stock/);
  });
  it("moving a receipt before/after sale re-splits both and sync carries bumped later state", async () => {
    const customer = (
      await rpc(f.db, "save_person", f.org, { id: uid(), name: "Backdate", kind: "customer" })
    ).id;
    const sale = await f.post(
      "sale",
      { amount: 5000, income_account_id: f.byCode[4010], person_id: customer },
      "2020-02-10",
    );
    const receive = await f.post(
      "receive",
      { amount: 3000, money_account_id: f.byRole.cash, person_id: customer },
      "2020-02-11",
    );
    const cursor = (await rpc(f.db, "pull_changes", f.org, 0, 1000)).cursor;
    await f.edit(receive, { date: "2020-02-09" });
    expect(await f.lines(sale.id)).toEqual([
      [1100, 2000, 0, customer, null, null],
      [2150, 3000, 0, customer, null, null],
      [4010, 0, 5000, null, null, null],
    ]);
    const changes = await rpc(f.db, "pull_changes", f.org, cursor);
    const synced = changes.entries.find((e: any) => e.id === sale.id);
    expect(synced.version).toBeGreaterThan(sale.version);
    expect(
      synced.lines.some((l: any) => l.account_id === f.byRole.customer_advance && l.debit === 3000),
    ).toBe(true);
    await f.edit(receive, { date: "2020-02-11" });
    expect(await f.lines(sale.id)).toEqual([
      [1100, 5000, 0, customer, null, null],
      [4010, 0, 5000, null, null, null],
    ]);
  });
  it("deleting sale converts receipt to advance; restore recovers identical balances", async () => {
    const customer = (
      await rpc(f.db, "save_person", f.org, { id: uid(), name: "Recovery", kind: "customer" })
    ).id;
    const sale = await f.post(
      "sale",
      { amount: 5000, income_account_id: f.byCode[4010], person_id: customer },
      "2020-03-01",
    );
    const receive = await f.post(
      "receive",
      { amount: 3000, money_account_id: f.byRole.cash, person_id: customer },
      "2020-03-02",
    );
    const before = await f.balances();
    const deleted = await rpc(f.db, "delete_entry", f.org, sale.id, sale.edit_version, uid());
    expect(deleted.deleted_at).toBeTruthy();
    expect(deleted.lines).toEqual([]);
    expect(await f.lines(receive.id)).toEqual([
      [1000, 3000, 0, null, null, null],
      [2150, 0, 3000, customer, null, null],
    ]);
    const op = uid();
    const restored = await rpc(f.db, "restore_entry", f.org, sale.id, op);
    expect(await f.balances()).toEqual(before);
    expect(await rpc(f.db, "restore_entry", f.org, sale.id, op)).toEqual(restored);
  });
  it("backdated purchase edits and deletions recalculate later COGS and restore stock value", async () => {
    const item = (
      await rpc(f.db, "save_item", f.org, {
        id: uid(),
        name: "Rebuilt stock",
        income_account_id: f.byCode[4010],
      })
    ).id;
    const purchase = await f.post(
      "purchase",
      { items: [{ item_id: item, qty: 3, unit_cost: 101 }], money_account_id: f.byRole.cash },
      "2020-04-01",
    );
    const sale = await f.post(
      "sale",
      { items: [{ item_id: item, qty: 2, unit_price: 300 }], money_account_id: f.byRole.cash },
      "2020-04-02",
    );
    const edited = await f.edit(purchase, {
      input: { items: [{ item_id: item, qty: 3, unit_cost: 103 }], money_account_id: f.byRole.cash },
    });
    expect((await f.lines(sale.id)).find(l => l[0] === 5000)?.[1]).toBe(206);
    // Deleting the only purchase would leave the later sale without stock: refused, nothing changes (audit F-001).
    await expect(rpc(f.db, "delete_entry", f.org, purchase.id, edited.edit_version, uid())).rejects.toThrow(
      /Not enough Rebuilt stock in stock/,
    );
    expect((await f.lines(sale.id)).find(l => l[0] === 5000)?.[1]).toBe(206);
    // A smaller backdated purchase that still covers the sale recalculates it.
    await f.edit(purchase, {
      input: { items: [{ item_id: item, qty: 2, unit_cost: 110 }], money_account_id: f.byRole.cash },
    });
    expect((await f.lines(sale.id)).find(l => l[0] === 5000)?.[1]).toBe(220);
  });
});

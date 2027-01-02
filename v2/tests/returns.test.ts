import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixture, report, type Fixture } from "./fixture";

// Every amount is exact paisa. Lines are [account role or code, debit, credit, person?, qty?].
describe("sale and purchase returns (database)", () => {
  let f: Fixture;
  const lines = async (id: string) =>
    (
      await f.db.query<{
        name: string;
        debit: number;
        credit: number;
        person_id: string | null;
        qty: string | null;
      }>(
        `select coalesce(a.role::text, a.code::text) as name, l.debit, l.credit, l.person_id, l.qty
       from public.entry_lines l join public.accounts a on a.id = l.account_id where l.entry_id = $1 order by l.id`,
        [id],
      )
    ).rows.map(l => [
      l.name,
      Number(l.debit),
      Number(l.credit),
      ...(l.person_id ? [l.person_id === f.people.customer ? "customer" : "supplier"] : []),
      ...(l.qty ? [l.qty] : []),
    ]);
  const profit = async () =>
    (await report(f.db, "profit_and_loss", f.org, "2020-01-01", "2020-12-31")).reduce(
      (n, r) => n + (r.type === "income" ? Number(r.amount) : -Number(r.amount)),
      0,
    );
  const stock = async () =>
    (await report(f.db, "stock_on_hand", f.org, "2020-12-31")).find(r => r.item_id === f.item)!;
  // A person's balance on one control account, positive in that account's normal direction.
  const person = async (id: string | undefined, role: string) =>
    Number(
      (await report(f.db, "person_balances", f.org, "2020-12-31")).find(
        r => r.person_id === id && r.account_id === f.byRole[role],
      )?.balance ?? 0,
    );
  beforeAll(async () => {
    f = await fixture();
    // 10 units at Rs 100 in stock (average cost 10000 paisa).
    await f.post(
      "purchase",
      { items: [{ item_id: f.item, qty: 10, unit_cost: 10000 }], money_account_id: f.byRole.cash },
      "2020-03-01",
    );
  });
  afterAll(async () => {
    await f?.db.close();
  });

  it("cash sale return of items: Dr Sales 15000, stock back at average cost 10000 (Dr Inventory, Cr COGS), Cr Cash 15000", async () => {
    await f.post(
      "sale",
      { items: [{ item_id: f.item, qty: 1, unit_price: 15000 }], money_account_id: f.byRole.cash },
      "2020-03-02",
    );
    const before = await profit();
    const r = await f.post(
      "sale_return",
      { items: [{ item_id: f.item, qty: 1, unit_price: 15000 }], money_account_id: f.byRole.cash },
      "2020-03-03",
    );
    expect(r.amount).toBe(15000);
    expect(await lines(r.id)).toEqual([
      ["4010", 15000, 0],
      ["inventory", 10000, 0, "1.000"],
      ["cogs", 0, 10000],
      ["cash", 0, 15000],
    ]);
    // The sale's 5000 margin is reversed exactly.
    expect(await profit()).toBe(before - 5000);
    expect(await stock()).toMatchObject({ qty: "10.000", value: 100000 });
  });
  it("on account: reduces what the customer owes first, the rest becomes their advance", async () => {
    await f.post(
      "sale",
      { amount: 4000, income_account_id: f.byCode[4010], person_id: f.people.customer },
      "2020-04-01",
    );
    const due = await person(f.people.customer, "receivable");
    expect(due).toBeGreaterThanOrEqual(4000);
    const r = await f.post(
      "sale_return",
      { amount: due + 1500, income_account_id: f.byCode[4010], person_id: f.people.customer },
      "2020-04-02",
    );
    expect(await lines(r.id)).toEqual([
      ["4010", due + 1500, 0],
      ["receivable", 0, due, "customer"],
      ["customer_advance", 0, 1500, "customer"],
    ]);
    expect(await person(f.people.customer, "receivable")).toBe(0);
    expect(await person(f.people.customer, "customer_advance")).toBe(1500);
  });
  it("cash purchase return at cost: Dr Cash 20000, Cr Inventory 20000 for 2 units, no COGS line", async () => {
    const before = await profit();
    const r = await f.post(
      "purchase_return",
      { items: [{ item_id: f.item, qty: 2, unit_cost: 10000 }], money_account_id: f.byRole.cash },
      "2020-05-01",
    );
    expect(await lines(r.id)).toEqual([
      ["inventory", 0, 20000, "-2.000"],
      ["cash", 20000, 0],
    ]);
    expect(await profit()).toBe(before);
    expect(await stock()).toMatchObject({ qty: "8.000", value: 80000 });
  });
  it("a refund above or below average cost goes to COGS, so stock value stays exact", async () => {
    const before = await profit();
    const above = await f.post(
      "purchase_return",
      { items: [{ item_id: f.item, qty: 1, unit_cost: 11000 }], money_account_id: f.byRole.cash },
      "2020-05-02",
    );
    expect(await lines(above.id)).toEqual([
      ["inventory", 0, 10000, "-1.000"],
      ["cogs", 0, 1000],
      ["cash", 11000, 0],
    ]);
    const below = await f.post(
      "purchase_return",
      { items: [{ item_id: f.item, qty: 1, unit_cost: 9500 }], money_account_id: f.byRole.cash },
      "2020-05-03",
    );
    expect(await lines(below.id)).toEqual([
      ["inventory", 0, 10000, "-1.000"],
      ["cogs", 500, 0],
      ["cash", 9500, 0],
    ]);
    expect(await profit()).toBe(before + 1000 - 500);
    expect(await stock()).toMatchObject({ qty: "6.000", value: 60000 });
  });
  it("on account: reduces what we owe the supplier first, the rest is owed back to us as their advance", async () => {
    await f.post(
      "purchase",
      { items: [{ item_id: f.item, qty: 1, unit_cost: 10000 }], person_id: f.people.supplier },
      "2020-06-01",
    );
    const owed = await person(f.people.supplier, "payable");
    expect(owed).toBeGreaterThan(0);
    const r = await f.post(
      "purchase_return",
      { items: [{ item_id: f.item, qty: 2, unit_cost: 10000 }], person_id: f.people.supplier },
      "2020-06-02",
    );
    expect(await lines(r.id)).toEqual([
      ["inventory", 0, 20000, "-2.000"],
      ["payable", owed, 0, "supplier"],
      ["supplier_advance", 20000 - owed, 0, "supplier"],
    ]);
    expect(await person(f.people.supplier, "payable")).toBe(0);
    expect(await person(f.people.supplier, "supplier_advance")).toBe(20000 - owed);
  });
  it("needs a person or a refund account, and keeps the books balanced", async () => {
    await expect(
      f.post("sale_return", { amount: 100, income_account_id: f.byCode[4010] }, "2020-06-03"),
    ).rejects.toThrow(/customer/);
    await expect(
      f.post("purchase_return", { items: [{ item_id: f.item, qty: 1, unit_cost: 1 }] }, "2020-06-03"),
    ).rejects.toThrow(/supplier/);
    const balances = await report(f.db, "account_balances", f.org, "2020-12-31");
    expect(balances.reduce((n, a) => n + Number(a.debit ?? 0) - Number(a.credit ?? 0), 0)).toBe(0);
  });
});

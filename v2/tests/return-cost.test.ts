import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixture, report, rpc, uid, type Fixture } from "./fixture";

// Audit F-001, reproduced exactly as the auditor described, then the fix. Exact paisa throughout.
describe("returns at the original sale's cost; no selling stock that is not there (database)", () => {
  let f: Fixture, item: string;
  const profit = async () =>
    (await report(f.db, "profit_and_loss", f.org, "2020-01-01", "2020-12-31")).reduce(
      (n, r) => n + (r.type === "income" ? Number(r.amount) : -Number(r.amount)),
      0,
    );
  const stock = async () =>
    (await report(f.db, "stock_on_hand", f.org, "2020-12-31")).find(r => r.item_id === item)!;
  const newItem = async (name: string) =>
    (await rpc(f.db, "save_item", f.org, { id: uid(), name, income_account_id: f.byCode[4010] }))
      .id as string;
  const buy = (qty: number, unit_cost: number, date: string) =>
    f.post("purchase", { items: [{ item_id: item, qty, unit_cost }], money_account_id: f.byRole.cash }, date);
  const sell = (qty: number, unit_price: number, date: string) =>
    f.post("sale", { items: [{ item_id: item, qty, unit_price }], money_account_id: f.byRole.cash }, date);
  const giveBack = (sale: string | null, qty: number, unit_price: number, date: string) =>
    f.post(
      "sale_return",
      {
        items: [{ item_id: item, qty, unit_price }],
        money_account_id: f.byRole.cash,
        ...(sale ? { sale_id: sale } : {}),
      },
      date,
    );
  beforeAll(async () => {
    f = await fixture();
  });
  afterAll(async () => {
    await f?.db.close();
  });

  it("audit case 1: buy at Rs 100 and Rs 300, sell both for Rs 1,000, refund both: profit and stock are back exactly", async () => {
    item = await newItem("Ink A");
    await buy(1, 10000, "2020-02-01");
    await buy(1, 30000, "2020-02-02");
    const p0 = await profit(),
      s0 = await stock();
    const sale = await sell(2, 50000, "2020-02-03");
    expect(await stock()).toMatchObject({ qty: "0.000", value: 0 });
    await giveBack(sale.id, 2, 50000, "2020-02-04");
    expect(await profit()).toBe(p0);
    expect(await stock()).toMatchObject({ qty: s0.qty, value: Number(s0.value) });
    expect(Number(s0.value)).toBe(40000);
  });

  it("audit case 2: a sale before the stock arrives is refused, so no value is left on zero stock", async () => {
    item = await newItem("Ink B");
    await expect(sell(1, 15000, "2020-03-01")).rejects.toThrow(/Not enough Ink B in stock/);
    await buy(1, 10000, "2020-03-02");
    const p0 = await profit();
    await sell(1, 15000, "2020-03-03");
    expect(await profit()).toBe(p0 + 5000);
    expect(await stock()).toMatchObject({ qty: "0.000", value: 0 });
  });

  it("partial returns split the cost in paisa and the last unit takes the remainder", async () => {
    item = await newItem("Ink C");
    await buy(1, 10000, "2020-04-01");
    await buy(2, 15000, "2020-04-01"); // 3 units, Rs 400, average 133.33
    const sale = await sell(3, 20000, "2020-04-02");
    const costs: number[] = [];
    for (const day of ["2020-04-03", "2020-04-04", "2020-04-05"]) {
      const r = await giveBack(sale.id, 1, 20000, day);
      costs.push(
        Number(
          (
            await f.db.query<{ debit: number }>(
              "select l.debit from public.entry_lines l join public.accounts a on a.id = l.account_id where l.entry_id = $1 and a.role = 'inventory'",
              [r.id],
            )
          ).rows[0]!.debit,
        ),
      );
    }
    expect(costs).toEqual([13333, 13333, 13334]);
    expect(await stock()).toMatchObject({ qty: "3.000", value: 40000 });
    await expect(giveBack(sale.id, 1, 20000, "2020-04-06")).rejects.toThrow(
      /Only 0 left to return from sale #/,
    );
  });

  it("refuses a return dated before its sale, of an item not on it, and deleting a sale that has returns", async () => {
    item = await newItem("Ink D");
    await buy(2, 10000, "2020-05-01");
    const sale = await sell(1, 15000, "2020-05-02");
    await expect(giveBack(sale.id, 1, 15000, "2020-05-01")).rejects.toThrow(/on or after the sale date/);
    const other = await newItem("Ink E");
    await expect(
      f.post(
        "sale_return",
        {
          items: [{ item_id: other, qty: 1, unit_price: 100 }],
          money_account_id: f.byRole.cash,
          sale_id: sale.id,
        },
        "2020-05-03",
      ),
    ).rejects.toThrow(/Ink E is not on sale #/);
    await giveBack(sale.id, 1, 15000, "2020-05-03");
    const current = await f.get(sale.id);
    await expect(rpc(f.db, "delete_entry", f.org, sale.id, current.edit_version, uid())).rejects.toThrow(
      /has returns. Delete them first/,
    );
  });

  it("a counter return without a sale keeps the average-cost estimate", async () => {
    item = await newItem("Ink F");
    await buy(2, 10000, "2020-06-01");
    await sell(1, 15000, "2020-06-02");
    const r = await giveBack(null, 1, 15000, "2020-06-03");
    expect(
      Number(
        (
          await f.db.query<{ debit: number }>(
            "select l.debit from public.entry_lines l join public.accounts a on a.id = l.account_id where l.entry_id = $1 and a.role = 'inventory'",
            [r.id],
          )
        ).rows[0]!.debit,
      ),
    ).toBe(10000);
  });
});

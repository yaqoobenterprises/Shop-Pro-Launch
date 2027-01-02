import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Book, type KnownPosition } from "../src/engine/book";
import type { Draft, Entry, EntryKind } from "../src/engine/types";
import { inputFromSql, object } from "../src/engine/validation";
import { cashShort, lowestCash, returnEstimate } from "../src/engine/daily-reports";
import { engineRows } from "./engine-fixture";
import { fixture, report, rpc, uid, type Fixture } from "./fixture";

// Release 2 of the 27 Dec 2026 plan. Every request goes to the database and to the app's own engine,
// and both must give the same answer, to the paisa and to the word.
let f: Fixture,
  book: Book,
  n = 0;
const local = (draft: Draft, known?: KnownPosition) =>
  book.post({ ...draft, input: inputFromSql(draft.input) }, known);
const cash = () => ({ money_account_id: f.byRole.cash });
const row = (item_id: string, qty: number, unit_price: number) => ({ item_id, qty, unit_price });
const lines = (
  rows: { account_id: string; item_id: string | null; debit: number | string; credit: number | string }[],
) => rows.map(l => `${l.account_id} ${l.item_id} ${Number(l.debit)} ${Number(l.credit)}`).sort();
async function post(kind: EntryKind, input: Record<string, unknown>, date: string) {
  const draft = { id: uid(), kind, input, date },
    e = await rpc<Entry>(f.db, "post_entry", f.org, draft),
    mine = local(draft, { no: e.no!, created_at: e.created_at });
  expect(mine.amount).toBe(Number(e.amount));
  const sql = await f.db.query<{ account_id: string; item_id: string | null; debit: number; credit: number }>(
    "select account_id, item_id, debit, credit from public.entry_lines where entry_id = $1",
    [e.id],
  );
  expect(lines(book.lines.get(e.id)!)).toEqual(lines(sql.rows));
  return e;
}
async function refused(
  kind: EntryKind,
  input: Record<string, unknown>,
  date: string,
  code: string,
  message: string,
) {
  const draft = { id: uid(), kind, input, date };
  await expect(rpc(f.db, "post_entry", f.org, draft)).rejects.toMatchObject({ hint: code, message });
  expect(() => local(draft)).toThrow(expect.objectContaining({ code, message }));
}
/** An item with 10 pieces that cost Rs 400 each, unless told otherwise. */
async function item(...buys: [qty: number, cost: number][]) {
  const it = await rpc(f.db, "save_item", f.org, {
    id: uid(),
    name: `Pan ${++n}`,
    income_account_id: f.byCode[4010],
  });
  book.items.set(it.id, it);
  for (const [qty, unit_cost] of buys.length ? buys : ([[10, 40000]] as const))
    await post("purchase", { items: [{ item_id: it.id, qty, unit_cost }], ...cash() }, "2020-02-01");
  return { id: it.id as string, name: it.name as string };
}
const costOf = (e: Entry) =>
  book.lines
    .get(e.id)!
    .filter(l => l.item_id)
    .reduce((sum, l) => sum + l.debit, 0);
const profit = () =>
  [...book.accounts.values()]
    .filter(a => a.type === "income" || a.type === "expense")
    .reduce((sum, a) => sum - book.balance(a.id), 0);
beforeAll(async () => {
  f = await fixture();
  book = new Book(await engineRows(f), { today: "2020-12-31" });
});
afterAll(async () => {
  await f?.db.close();
});

describe("a unit goes back at a price it was sold at", () => {
  it("the review's example: one sold at Rs 900 and one at Rs 600 never pay back Rs 1,800", async () => {
    const it1 = await item(),
      sale = await post(
        "sale",
        { items: [row(it1.id, 1, 90000), row(it1.id, 1, 60000)], ...cash() },
        "2020-03-01",
      ),
      back = { sale_id: sale.id, ...cash() };
    await refused(
      "sale_return",
      { items: [row(it1.id, 2, 90000)], ...back },
      "2020-03-02",
      "amount",
      `Only 1 ${it1.name} can still be returned at Rs 900.00 from sale #${sale.no}`,
    );
    await refused(
      "sale_return",
      { items: [row(it1.id, 1, 90000), row(it1.id, 1, 60100)], ...back },
      "2020-03-02",
      "amount",
      `Only 0 ${it1.name} can still be returned at Rs 601.00 from sale #${sale.no}`,
    );
    // One at a time: the second one at the high price is refused, at its own price it is fine.
    await post("sale_return", { items: [row(it1.id, 1, 90000)], ...back }, "2020-03-02");
    await refused(
      "sale_return",
      { items: [row(it1.id, 1, 90000)], ...back },
      "2020-03-03",
      "amount",
      `Only 0 ${it1.name} can still be returned at Rs 900.00 from sale #${sale.no}`,
    );
    expect(
      (await post("sale_return", { items: [row(it1.id, 1, 60000)], ...back }, "2020-03-03")).amount,
    ).toBe(60000);
  });
  it("the same without the sale, over several sales and returns, and a lower price is always allowed", async () => {
    const it1 = await item(),
      first = await post("sale", { items: [row(it1.id, 1, 90000)], ...cash() }, "2020-03-01");
    await post("sale", { items: [row(it1.id, 2, 60000)], ...cash() }, "2020-03-01");
    await refused(
      "sale_return",
      { items: [row(it1.id, 2, 90000)], ...cash() },
      "2020-03-02",
      "amount",
      `Only 1 ${it1.name} can still be returned at Rs 900.00`,
    );
    await post("sale_return", { items: [row(it1.id, 1, 90000)], ...cash() }, "2020-03-02");
    // The Rs 900 unit is back already, so the same unit cannot come back again with its sale.
    await refused(
      "sale_return",
      { items: [row(it1.id, 1, 90000)], sale_id: first.id, ...cash() },
      "2020-03-03",
      "amount",
      `Only 0 ${it1.name} can still be returned at Rs 900.00`,
    );
    await post(
      "sale_return",
      { items: [row(it1.id, 1, 10000), row(it1.id, 1, 60000)], ...cash() },
      "2020-03-03",
    );
  });
  it("two units returned at Rs 600 leave no room for a Rs 900 one when only two sold for that much", async () => {
    const it1 = await item();
    await post(
      "sale",
      { items: [row(it1.id, 1, 90000), row(it1.id, 1, 60000), row(it1.id, 1, 10000)], ...cash() },
      "2020-03-01",
    );
    await post("sale_return", { items: [row(it1.id, 2, 60000)], ...cash() }, "2020-03-02");
    await refused(
      "sale_return",
      { items: [row(it1.id, 1, 90000)], ...cash() },
      "2020-03-03",
      "amount",
      `Only 0 ${it1.name} can still be returned at Rs 900.00`,
    );
    expect(
      (await post("sale_return", { items: [row(it1.id, 1, 10000)], ...cash() }, "2020-03-03")).amount,
    ).toBe(10000);
  });
  it("two items in one return are counted apart", async () => {
    const pan = await item(),
      pot = await item(),
      rows = [row(pan.id, 3, 24000), row(pot.id, 1, 49000)],
      sale = await post("sale", { items: rows, ...cash() }, "2020-03-01");
    expect(
      (await post("sale_return", { items: rows, sale_id: sale.id, ...cash() }, "2020-03-02")).amount,
    ).toBe(121000);
    await post("sale", { items: rows, ...cash() }, "2020-03-03");
    expect((await post("sale_return", { items: rows, ...cash() }, "2020-03-04")).amount).toBe(121000);
  });
  it("parts of a unit never add up to more than the bill, and a refund by amount needs no sale", async () => {
    const it1 = await item(),
      sale = await post("sale", { items: [row(it1.id, 1, 101)], ...cash() }, "2020-03-01");
    const back = [];
    for (const day of ["2020-03-02", "2020-03-03"])
      back.push(
        (await post("sale_return", { items: [row(it1.id, 0.5, 101)], sale_id: sale.id, ...cash() }, day))
          .amount,
      );
    expect(back).toEqual([51, 50]);
    await refused(
      "sale_return",
      { amount: 100, income_account_id: f.byCode[4010], sale_id: sale.id, ...cash() },
      "2020-03-04",
      "item",
      `Choose what came back from sale #${sale.no}`,
    );
  });
});

describe("a return without the sale takes back what the goods cost when they were sold", () => {
  it("the review's example: sold at a cost of Rs 400, bought again at Rs 700, returned: profit and stock are back exactly", async () => {
    const it1 = await item([1, 40000]),
      before = profit();
    await post("sale", { items: [row(it1.id, 1, 90000)], ...cash() }, "2020-03-01");
    await post(
      "purchase",
      { items: [{ item_id: it1.id, qty: 1, unit_cost: 70000 }], ...cash() },
      "2020-03-02",
    );
    expect(
      costOf(await post("sale_return", { items: [row(it1.id, 1, 90000)], ...cash() }, "2020-03-03")),
    ).toBe(40000);
    expect(profit()).toBe(before);
    expect(
      (await report(f.db, "stock_on_hand", f.org, "2020-12-31")).find(r => r.item_id === it1.id),
    ).toMatchObject({ qty: "2.000", value: 110000 });
  });
  it("with and without the sale together, never more cost comes back than was sold", async () => {
    const it1 = await item([1, 10000]),
      before = profit(),
      dear = await post("sale", { items: [row(it1.id, 1, 50000)], ...cash() }, "2020-03-01");
    await post(
      "purchase",
      { items: [{ item_id: it1.id, qty: 3, unit_cost: 1000 }], ...cash() },
      "2020-03-02",
    );
    await post("sale", { items: [row(it1.id, 3, 50000)], ...cash() }, "2020-03-03");
    const costs = [];
    costs.push(
      costOf(await post("sale_return", { items: [row(it1.id, 2, 50000)], ...cash() }, "2020-03-04")),
    );
    costs.push(
      costOf(
        await post(
          "sale_return",
          { items: [row(it1.id, 1, 50000)], sale_id: dear.id, ...cash() },
          "2020-03-05",
        ),
      ),
    );
    costs.push(
      costOf(await post("sale_return", { items: [row(it1.id, 1, 50000)], ...cash() }, "2020-03-06")),
    );
    expect(costs).toEqual([6500, 6500, 0]);
    expect(profit()).toBe(before);
  });
});

it("random sales and returns: both engines agree, and money and cost never come back twice", async () => {
  let seed = 20261227,
    accepted = 0,
    stopped = 0;
  const rnd = (max: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor(seed / 65536) % max;
  };
  const pick = <T>(list: readonly T[]) => list[rnd(list.length)]!;
  for (let round = 0; round < 5; round++) {
    const it1 = await item([3, 33333], [4, 10001]),
      other = await item([90, 5000]),
      sales: Entry[] = [];
    let sold = 0,
      paid = 0;
    for (let day = 1; day <= 28; day++) {
      const date = `2020-05-${String(day).padStart(2, "0")}`,
        rows = () =>
          Array.from({ length: 1 + rnd(3) }, () =>
            row(rnd(4) ? it1.id : other.id, pick([0.333, 0.5, 1, 2]), pick([60007, 90001, 120000])),
          );
      const sale = rnd(3) ? pick(sales) : undefined,
        kind = !sales.length || rnd(5) < 2 ? "sale" : "sale_return";
      const draft = {
        id: uid(),
        kind: kind as EntryKind,
        date,
        input: { items: rows(), ...(kind === "sale_return" && sale ? { sale_id: sale.id } : {}), ...cash() },
      };
      let error: { hint?: string; message: string } | undefined, e: Entry | undefined;
      try {
        e = await rpc<Entry>(f.db, "post_entry", f.org, draft);
      } catch (x) {
        error = x as { hint: string; message: string };
      }
      if (!e) {
        stopped++;
        expect(() => local(draft)).toThrow(
          expect.objectContaining({ code: error!.hint, message: error!.message }),
        );
        continue;
      }
      accepted++;
      const mine = local(draft, { no: e.no!, created_at: e.created_at });
      expect(mine.amount).toBe(Number(e.amount));
      if (kind === "sale") {
        sales.push(e);
        sold += mine.amount;
      } else {
        paid += mine.amount;
        if (sale)
          expect(
            [...book.entries.values()]
              .filter(r => object(r.input).sale_id === sale.id)
              .reduce((s, r) => s + r.amount, 0),
          ).toBeLessThanOrEqual(Number(sale.amount));
      }
      const out = [...book.entries.values()]
        .filter(r => r.item_ids.includes(it1.id) && (r.kind === "sale" || r.kind === "sale_return"))
        .flatMap(r => book.lines.get(r.id)!)
        .filter(l => l.item_id)
        .reduce((s, l) => s + l.credit - l.debit, 0);
      expect(out).toBeGreaterThanOrEqual(0);
    }
    // A paisa per part of a unit is the most that rounding can add across different sales.
    expect(paid).toBeLessThanOrEqual(sold + 84);
    const sql = (await report(f.db, "stock_on_hand", f.org, "2020-12-31")).find(r => r.item_id === it1.id)!;
    expect([Math.round(Number(sql.qty) * 1000), Number(sql.value)]).toEqual([
      book.stock(it1.id).qtyMilli,
      book.stock(it1.id).value,
    ]);
  }
  expect(accepted).toBeGreaterThan(40);
  expect(stopped).toBeGreaterThan(20);
});

it("an item has one opening stock, also through a restore; a deleted one makes room", async () => {
  const it1 = await item([1, 100]),
    opening = (qty: number) => ({ item_id: it1.id, qty, unit_cost: 60000 });
  const first = await post("opening", opening(10), "2020-01-01"),
    message = (no: number | null) =>
      `${it1.name} already has opening stock, in entry #${no}. Use Adjust stock to change the count`;
  await refused("opening", opening(10), "2020-01-01", "opening", message(first.no));
  await refused("opening", opening(5), "2020-04-01", "opening", message(first.no));
  await f.edit(first, { input: opening(12) });
  await rpc(f.db, "delete_entry", f.org, first.id, (await f.get(first.id)).edit_version, uid());
  const again = await f.post("opening", opening(3), "2020-01-02");
  await expect(rpc(f.db, "restore_entry", f.org, first.id, uid())).rejects.toMatchObject({
    hint: "opening",
    message: message(again.no),
  });
});

describe("what the form says before saving", () => {
  const shop = async () => {
    const own = new Book(
        await engineRows({
          ...f,
          org: await rpc<string>(f.db, "create_organization", `Cash ${uid()}`, "Owner"),
        }),
        { today: "2020-12-31" },
      ),
      drawer = own.roleAccount("cash").id;
    const income = [...own.accounts.values()].find(a => a.code === 4010)!.id,
      rent = [...own.accounts.values()].find(a => a.code === 5020)!.id;
    const sale = (amount: number, date: string) =>
      own.post({
        id: uid(),
        kind: "sale",
        date,
        input: { amount, income_account_id: income, money_account_id: drawer },
      });
    const expense = (amount: number, date: string, id = uid()) => ({
      id,
      kind: "expense" as const,
      date,
      input: { amount, expense_account_id: rent, money_account_id: drawer },
    });
    return { own, sale, expense, income, drawer };
  };
  it("warns when cash goes below zero on any day from the entry's date on, and only when it was not already", async () => {
    const { own, sale, expense } = await shop();
    sale(50000, "2020-06-01");
    own.post(expense(30000, "2020-06-10"));
    sale(90000, "2020-06-20");
    expect(lowestCash(own, "2020-06-05")).toEqual({ low: 20000, on: "2020-06-10" });
    expect(cashShort(own, expense(20000, "2020-06-05"))).toBeNull();
    expect(cashShort(own, expense(20001, "2020-06-05"))).toEqual({
      before: 20000,
      out: 20001,
      after: -1,
      on: "2020-06-10",
    });
    expect(cashShort(own, expense(110000, "2020-06-20"))).toBeNull();
    const saved = own.post(expense(60000, "2020-06-05"));
    expect(cashShort(own, expense(10000, "2020-06-06"))).toBeNull(); // Already below: said once, not on every entry.
    expect(cashShort(own, { ...expense(10000, "2020-06-05"), id: saved.id }, true)).toBeNull();
  });
  it("shows the estimated cost of goods taken back without their sale, and nothing for a known sale", async () => {
    const { own, income, drawer } = await shop(),
      pan = uid();
    own.items.set(pan, {
      ...[...book.items.values()][0]!,
      id: pan,
      org_id: own.organization.id,
      income_account_id: income,
      name: "Pan",
    });
    own.post({
      id: uid(),
      kind: "opening",
      date: "2020-01-01",
      input: { item_id: pan, qtyMilli: 2000, unit_cost: 40000 },
    });
    const items = [{ item_id: pan, qtyMilli: 1000, unit_price: 90000 }],
      sale = own.post({
        id: uid(),
        kind: "sale",
        date: "2020-02-01",
        input: { items, money_account_id: drawer },
      });
    const back = {
      id: uid(),
      kind: "sale_return" as const,
      date: "2020-02-02",
      input: { items, money_account_id: drawer },
    };
    expect(returnEstimate(own, back)).toEqual({
      refund: 90000,
      cost: 40000,
      rows: [{ item: pan, qtyMilli: 1000, cost: 40000 }],
    });
    expect(returnEstimate(own, { ...back, input: { ...back.input, sale_id: sale.id } })).toBeNull();
    expect(
      returnEstimate(own, {
        ...back,
        input: { amount: 100, income_account_id: income, money_account_id: drawer },
      }),
    ).toBeNull();
    own.post(back);
    expect(returnEstimate(own, back, true)).toBeNull();
  });
});

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Book, type KnownPosition } from "../src/engine/book";
import type { Draft, Entry, EntryKind } from "../src/engine/types";
import { inputFromSql } from "../src/engine/validation";
import { engineRows } from "./engine-fixture";
import { fixture, report, rpc, uid, type Fixture } from "./fixture";

// Review 26 Dec 2026, batch 2. Every request goes to the database and to the app's own engine,
// and both must give the same answer.
let f: Fixture, book: Book;
const local = (draft: Draft, known?: KnownPosition) =>
  book.post({ ...draft, input: inputFromSql(draft.input) }, known);
async function post(kind: EntryKind, input: Record<string, unknown>, date: string) {
  const draft = { id: uid(), kind, input, date },
    e = await rpc<Entry>(f.db, "post_entry", f.org, draft);
  expect(local(draft, { no: e.no!, created_at: e.created_at }).amount).toBe(e.amount);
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
let n = 0;
async function stocked(qty = 10) {
  const item = await rpc(f.db, "save_item", f.org, {
    id: uid(),
    name: `Pen ${++n}`,
    income_account_id: f.byCode[4010],
  });
  book.items.set(item.id, item);
  await post(
    "purchase",
    { items: [{ item_id: item.id, qty, unit_cost: 1000 }], money_account_id: f.byRole.cash },
    "2020-02-01",
  );
  return { id: item.id as string, name: item.name as string };
}
const cash = () => ({ money_account_id: f.byRole.cash });
const row = (item_id: string, qty: number, unit_price = 1500) => ({ item_id, qty, unit_price });
const onHand = async (item: string) =>
  (await report(f.db, "stock_on_hand", f.org, "2020-12-31")).find(r => r.item_id === item);
beforeAll(async () => {
  f = await fixture();
  book = new Book(await engineRows(f), { today: "2020-12-31" });
});
afterAll(async () => {
  await f?.db.close();
});

describe("returns", () => {
  it("one item on two rows cannot come back twice", async () => {
    const item = await stocked(),
      sale = await post("sale", { items: [row(item.id, 2)], ...cash() }, "2020-03-01");
    await refused(
      "sale_return",
      { items: [row(item.id, 2), row(item.id, 2)], sale_id: sale.id, ...cash() },
      "2020-03-02",
      "qty",
      `Only 0 left to return from sale #${sale.no}`,
    );
    await refused(
      "sale_return",
      { items: [row(item.id, 1), row(item.id, 1.5)], sale_id: sale.id, ...cash() },
      "2020-03-02",
      "qty",
      `Only 1 left to return from sale #${sale.no}`,
    );
    // Two rows that add up to the sale are fine, and take back exactly the sale's cost.
    await post(
      "sale_return",
      { items: [row(item.id, 0.5), row(item.id, 1.5)], sale_id: sale.id, ...cash() },
      "2020-03-02",
    );
    expect(await onHand(item.id)).toMatchObject({ qty: "10.000", value: 10000 });
  });

  it("goods brought back without the sale cannot come back again with it, in either order", async () => {
    const item = await stocked(),
      sale = await post("sale", { items: [row(item.id, 2)], ...cash() }, "2020-03-01");
    await post("sale_return", { items: [row(item.id, 2)], ...cash() }, "2020-03-02");
    await refused(
      "sale_return",
      { items: [row(item.id, 1)], sale_id: sale.id, ...cash() },
      "2020-03-03",
      "qty",
      `Only 0 ${item.name} sold and not yet returned`,
    );
    // A counter return dated before a linked one that is already there is refused too.
    const other = await stocked(),
      second = await post("sale", { items: [row(other.id, 2)], ...cash() }, "2020-03-01");
    await post("sale_return", { items: [row(other.id, 2)], sale_id: second.id, ...cash() }, "2020-03-05");
    await refused(
      "sale_return",
      { items: [row(other.id, 1)], ...cash() },
      "2020-03-02",
      "qty",
      `Only 1 ${other.name} sold and not yet returned`,
    );
    expect(await onHand(other.id)).toMatchObject({ qty: "10.000", value: 10000 });
  });

  it("a return without the sale pays back at most the highest price it was sold for", async () => {
    const item = await stocked();
    await post("sale", { items: [row(item.id, 2, 1500)], ...cash() }, "2020-03-01");
    await post("sale", { items: [row(item.id, 1, 1800)], ...cash() }, "2020-03-02");
    await refused(
      "sale_return",
      { items: [row(item.id, 1, 150000)], ...cash() },
      "2020-03-03",
      "amount",
      `The return price cannot be more than Rs 18.00, the highest price ${item.name} was sold for`,
    );
    // Only sales before the return count.
    await refused(
      "sale_return",
      { items: [row(item.id, 1, 1800)], ...cash() },
      "2020-03-01",
      "amount",
      `The return price cannot be more than Rs 15.00, the highest price ${item.name} was sold for`,
    );
    expect(
      (await post("sale_return", { items: [row(item.id, 1, 1800)], ...cash() }, "2020-03-03")).amount,
    ).toBe(1800);
  });

  it("an amount-only return is not blocked: the form warns instead", async () => {
    expect(
      (
        await post(
          "sale_return",
          { amount: 9000000, income_account_id: f.byCode[4010], ...cash() },
          "2020-03-03",
        )
      ).amount,
    ).toBe(9000000);
  });
});

describe("monthly bills", () => {
  const bill = (bill_id: string, bill_month: unknown, more = {}) => ({
    amount: 500000,
    expense_account_id: f.byCode[5020],
    ...cash(),
    bill_id,
    bill_month,
    ...more,
  });
  it("one entry per bill per month, also through an edit or a restore", async () => {
    const rent = uid(),
      dec = await post("expense", bill(rent, "2020-06"), "2020-06-01"),
      message = `This bill is already recorded for that month, in entry #${dec.no}`;
    await refused("expense", bill(rent, "2020-06", { amount: 1 }), "2020-06-02", "bill", message);
    const july = await post("expense", bill(rent, "2020-07"), "2020-07-01");
    await post("expense", bill(uid(), "2020-06"), "2020-06-01");
    // The recorded entry itself can still be edited, but not moved onto a month that is done.
    await f.edit(dec, { input: bill(rent, "2020-06", { amount: 600000 }) });
    await expect(f.edit(july, { input: bill(rent, "2020-06") })).rejects.toMatchObject({
      hint: "bill",
      message,
    });
    // Deleting it frees the month; restoring it then finds the month taken.
    await rpc(f.db, "delete_entry", f.org, dec.id, (await f.get(dec.id)).edit_version, uid());
    const again = await f.post("expense", bill(rent, "2020-06"), "2020-06-03");
    await expect(rpc(f.db, "restore_entry", f.org, dec.id, uid())).rejects.toMatchObject({
      hint: "bill",
      message: `This bill is already recorded for that month, in entry #${again.no}`,
    });
  });
  it("a bill needs a real month; an ordinary expense needs none", async () => {
    for (const month of [undefined, "2020-13", "June", 6])
      await refused("expense", bill(uid(), month), "2020-06-01", "month", "Choose a month");
    await post("expense", { amount: 100, expense_account_id: f.byCode[5020], ...cash() }, "2020-06-01");
  });
});

describe("purchase by the price of the whole row", () => {
  it("12 for Rs 1,000 posts Rs 1,000, and selling all 12 costs exactly Rs 1,000", async () => {
    const item = await stocked(1);
    await post("stock_adjust", { item_id: item.id, qty: -1 }, "2020-02-02");
    const buy = await post(
      "purchase",
      { items: [{ item_id: item.id, qty: 12, unit_cost: 8333, amount: 100000 }], ...cash() },
      "2020-04-01",
    );
    expect(buy.amount).toBe(100000);
    expect(await onHand(item.id)).toMatchObject({ qty: "12.000", value: 100000 });
    await post("sale", { items: [row(item.id, 7, 9000)], ...cash() }, "2020-04-02");
    await post("sale", { items: [row(item.id, 5, 9000)], ...cash() }, "2020-04-02");
    expect(await onHand(item.id)).toMatchObject({ qty: "0.000", value: 0 });
  });
  it("works for goods sent back, and refuses a bad amount", async () => {
    const item = await stocked(12);
    expect(
      (
        await post(
          "purchase_return",
          { items: [{ item_id: item.id, qty: 3, amount: 2500 }], ...cash() },
          "2020-04-01",
        )
      ).amount,
    ).toBe(2500);
    for (const amount of [-1, 10.5, null, "1000"])
      await refused(
        "purchase",
        { items: [{ item_id: item.id, qty: 1, unit_cost: 1000, amount }], ...cash() },
        "2020-04-01",
        "amount",
        "Enter an amount",
      );
    await refused(
      "purchase",
      { items: [{ item_id: item.id, qty: 1 }], ...cash() },
      "2020-04-01",
      "amount",
      "Enter an amount",
    );
  });
});

// Release 1 (27 Dec 2026): old balances never turn into surprise advances, and returns know their sale.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixture, uid, type Fixture } from "./fixture";
import { paymentDue } from "../src/engine/daily-reports";
import { paymentSplit } from "../src/app/daily/SaveChecks";
import { leftToReturn, returnOf, toDraft } from "../src/app/daily/draft";
import { sampleBook } from "../src/dev/daily-fixture";

const setup = () => {
  const book = sampleBook(true),
    cash = book.roleAccount("cash").id,
    income = [...book.accounts.values()].find(a => a.code === 4010)!.id;
  const [ahmed, hassan, ali] = ["customer", "supplier", "lender"].map(
    k => [...book.people.values()].find(p => p.kind === k)!.id,
  ) as [string, string, string];
  let n = 0;
  const post = (
    kind: Parameters<typeof book.post>[0]["kind"],
    date: string,
    input: Record<string, unknown>,
  ) => book.post({ id: uid(), kind, date, memo: "", input }, { no: ++n, created_at: `${date}T09:00:00Z` });
  return { book, cash, income, ahmed, hassan, ali, post };
};
describe("what a payment can clear", () => {
  it("uses the balance on the payment's own date, and never one that a later payment already cleared", () => {
    const { book, cash, income, ahmed, post } = setup();
    post("sale", "2026-12-01", { income_account_id: income, person_id: ahmed, amount: 500000 });
    expect(paymentDue(book, "receive", ahmed, "2026-11-30")).toBe(0);
    expect(paymentDue(book, "receive", ahmed, "2026-12-05")).toBe(500000);
    post("receive", "2026-12-10", { money_account_id: cash, person_id: ahmed, amount: 350000 });
    expect(paymentDue(book, "receive", ahmed, "2026-12-05")).toBe(150000);
    expect(paymentDue(book, "receive", ahmed, "2026-12-20")).toBe(150000);
  });
  it("splits Rs 5,000 against Rs 4,000 due into Rs 4,000 cleared and Rs 1,000 extra, exactly as the books will post it", () => {
    const { book, cash, income, ahmed, post } = setup();
    post("sale", "2026-12-01", { income_account_id: income, person_id: ahmed, amount: 400000 });
    const draft = {
      id: uid(),
      kind: "receive" as const,
      date: "2026-12-20",
      memo: "",
      input: { money_account_id: cash, person_id: ahmed, amount: 500000 },
    };
    expect(paymentSplit(book, draft)).toMatchObject({ due: 400000, extra: 100000, amount: 500000 });
    const e = book.post(draft),
      of = (role: "receivable" | "customer_advance") =>
        book.lines.get(e.id)!.find(l => l.account_id === book.roleAccount(role).id)?.credit ?? 0;
    expect([of("receivable"), of("customer_advance")]).toEqual([400000, 100000]);
  });
  it("leaves the payment being edited out of its own balance", () => {
    const { book, cash, income, ahmed, post } = setup();
    post("sale", "2026-12-01", { income_account_id: income, person_id: ahmed, amount: 400000 });
    const paid = post("receive", "2026-12-02", { money_account_id: cash, person_id: ahmed, amount: 400000 });
    expect(paymentDue(book, "receive", ahmed, "2026-12-02")).toBe(0);
    expect(paymentDue(book, "receive", ahmed, "2026-12-02", paid.id)).toBe(400000);
    expect(
      paymentSplit(book, { ...paid, input: { ...(paid.input as object), amount: 400100 } }, true),
    ).toMatchObject({ due: 400000, extra: 100 });
  });
  it("works for suppliers and loans, and is nothing for other entries or an unknown person", () => {
    const { book, cash, hassan, ali, post } = setup(),
      rent = [...book.accounts.values()].find(a => a.code === 5020)!.id;
    post("expense", "2026-12-01", { expense_account_id: rent, person_id: hassan, amount: 70000 });
    post("loan_in", "2026-12-01", { money_account_id: cash, person_id: ali, amount: 90000 });
    expect(paymentDue(book, "pay", hassan, "2026-12-20")).toBe(70000);
    expect(paymentDue(book, "loan_out", ali, "2026-12-20")).toBe(90000);
    expect(paymentDue(book, "sale", hassan, "2026-12-20")).toBe(0);
    expect(paymentDue(book, "pay", uid(), "2026-12-20")).toBe(0);
    expect(
      paymentSplit(book, {
        id: uid(),
        kind: "expense",
        date: "2026-12-20",
        input: { person_id: hassan, amount: 1 },
      }),
    ).toBeNull();
  });
});
describe("a return form opened from its sale", () => {
  const withSale = (credit: boolean) => {
    const s = setup(),
      [rice, oil] = [...s.book.items.values()];
    s.post("purchase", "2026-12-01", {
      money_account_id: s.cash,
      items: [rice, oil].map(i => ({ item_id: i!.id, qtyMilli: 10000, unit_cost: 20000 })),
    });
    const sale = s.post("sale", "2026-12-02", {
      ...(credit ? { person_id: s.ahmed, money_account_id: null } : { money_account_id: s.cash }),
      items: [
        { item_id: rice!.id, qtyMilli: 3000, unit_price: 24000 },
        { item_id: oil!.id, qtyMilli: 1000, unit_price: 49000 },
      ],
    });
    return { ...s, sale, rice: rice!, oil: oil! };
  };
  it("offers only what is still out after earlier returns, and nothing once all is back", () => {
    const { book, sale, rice, oil } = withSale(true);
    const first = returnOf(book, sale);
    first.rows = [{ ...first.rows[0]!, qty: "2" }, first.rows[1]!];
    book.post(toDraft(first));
    expect(leftToReturn(book, sale)).toEqual([1000, 0]);
    const second = returnOf(book, sale);
    expect(second.rows.map(r => [r.item, r.qty])).toEqual([[rice.id, "1"]]);
    const e = book.post(toDraft(second));
    expect(leftToReturn(book, sale)).toEqual([0, 0]);
    book.remove(e.id);
    expect(leftToReturn(book, sale)).toEqual([1000, 0]);
    expect(oil.id).not.toBe(rice.id);
  });
  it("keeps the sale's customer when a sale on credit is refunded in cash; their dues stay the same", () => {
    const { book, cash, sale, ahmed } = withSale(true),
      form = { ...returnOf(book, sale), method: "cash" as const, account: cash };
    const draft = toDraft(form);
    expect(draft.input).toMatchObject({ person_id: ahmed, money_account_id: cash, sale_id: sale.id });
    const e = book.post(draft);
    expect(e.amount).toBe(121000);
    expect(book.balance(book.roleAccount("receivable").id, ahmed)).toBe(121000);
    // Without the customer the books refuse it, which is what used to happen.
    book.remove(e.id);
    expect(() =>
      book.post({ ...draft, id: uid(), input: { ...(draft.input as object), person_id: null } }),
    ).toThrow(/must go to the customer on sale #2/);
  });
  it("one item sold at two prices: what is left keeps its own price, whichever came back first", () => {
    const { book, sale, rice, cash } = withSale(false),
      both = book.post({
        id: uid(),
        kind: "sale",
        date: "2026-12-03",
        input: {
          money_account_id: cash,
          items: [90000, 60000].map(unit_price => ({ item_id: rice.id, qtyMilli: 1000, unit_price })),
        },
      });
    const first = returnOf(book, both);
    first.rows = [first.rows[1]!];
    expect(book.post(toDraft(first)).amount).toBe(60000);
    const second = returnOf(book, both);
    expect(second.rows.map(r => [r.qty, r.price])).toEqual([["1", "900"]]);
    expect(book.post(toDraft(second)).amount).toBe(90000);
    expect(leftToReturn(book, both)).toEqual([0, 0]);
    expect(sale.id).not.toBe(both.id);
  });
  it("a cash sale's return carries no customer", () => {
    const { book, sale } = withSale(false);
    expect(toDraft(returnOf(book, sale)).input).not.toHaveProperty("person_id");
  });
});
describe("the same cash refund on the database", () => {
  let f: Fixture;
  beforeAll(async () => {
    f = await fixture();
  });
  afterAll(async () => {
    await f?.db.close();
  });
  it("takes the cash from the till, brings the stock back and leaves what they owe", async () => {
    await f.post(
      "purchase",
      { items: [{ item_id: f.item, qty: 2, unit_cost: 10000 }], money_account_id: f.byRole.cash },
      "2020-06-01",
    );
    const sale = await f.post(
      "sale",
      { items: [{ item_id: f.item, qty: 2, unit_price: 15000 }], person_id: f.people.customer },
      "2020-06-02",
    );
    const back = await f.post(
      "sale_return",
      {
        items: [{ item_id: f.item, qty: 1, unit_price: 15000 }],
        person_id: f.people.customer,
        money_account_id: f.byRole.cash,
        sale_id: sale.id,
      },
      "2020-06-03",
    );
    const balances = Object.fromEntries((await f.balances()).map(a => [a.role ?? a.code, Number(a.balance)]));
    expect(back.amount).toBe(15000);
    expect(balances.receivable).toBe(30000);
    expect(balances.cash).toBe(-20000 - 15000);
    expect(balances.inventory).toBe(10000);
  });
});

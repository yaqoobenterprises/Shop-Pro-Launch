import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixture, report, rpc, uid, type Fixture } from "./fixture";
import { signIn } from "./setup";

// Audit 23 Dec 2026, batch 1: each case was accepted before this change.
describe("stock and return guards (database)", () => {
  let f: Fixture;
  const newItem = async (name: string) =>
    (await rpc(f.db, "save_item", f.org, { id: uid(), name, income_account_id: f.byCode[4010] }))
      .id as string;
  const stockOf = async (item: string) =>
    (await report(f.db, "stock_on_hand", f.org, "2020-12-31")).find(r => r.item_id === item);
  const buy = (item: string, qty: number, unit_cost: number, date: string) =>
    f.post("purchase", { items: [{ item_id: item, qty, unit_cost }], money_account_id: f.byRole.cash }, date);
  const sell = (
    item: string,
    qty: number,
    unit_price: number,
    date: string,
    who: Record<string, string> = { money_account_id: f.byRole.cash! },
  ) => f.post("sale", { items: [{ item_id: item, qty, unit_price }], ...who }, date);
  beforeAll(async () => {
    f = await fixture();
  });
  afterAll(async () => {
    await f?.db.close();
  });

  it("A2: a purchase return cannot send back more than is in stock", async () => {
    const item = await newItem("Paint A");
    await expect(
      f.post(
        "purchase_return",
        { items: [{ item_id: item, qty: 5, unit_cost: 1000 }], money_account_id: f.byRole.cash },
        "2020-02-01",
      ),
    ).rejects.toThrow(/Only 0 Paint A in stock to return/);
    await buy(item, 1, 1000, "2020-02-02");
    await expect(
      f.post(
        "purchase_return",
        { items: [{ item_id: item, qty: 9, unit_cost: 1000 }], money_account_id: f.byRole.cash },
        "2020-02-03",
      ),
    ).rejects.toThrow(/Only 1 Paint A in stock to return/);
    await f.post(
      "purchase_return",
      { items: [{ item_id: item, qty: 1, unit_cost: 1000 }], money_account_id: f.byRole.cash },
      "2020-02-03",
    );
    expect(await stockOf(item)).toMatchObject({ qty: "0.000", value: 0 });
  });

  it("A3: a stock adjustment cannot take stock below zero", async () => {
    const item = await newItem("Paint B");
    await buy(item, 2, 1000, "2020-03-01");
    await expect(f.post("stock_adjust", { item_id: item, qty: -7 }, "2020-03-02")).rejects.toThrow(
      /Only 2 Paint B in stock/,
    );
    await f.post("stock_adjust", { item_id: item, qty: -2 }, "2020-03-02");
    expect(await stockOf(item)).toMatchObject({ qty: "0.000", value: 0 });
  });

  it("A4: a counter return cannot bring back more than was sold and not yet returned", async () => {
    const item = await newItem("Paint C");
    const counter = (qty: number, date: string) =>
      f.post(
        "sale_return",
        { items: [{ item_id: item, qty, unit_price: 1500 }], money_account_id: f.byRole.cash },
        date,
      );
    await expect(counter(50, "2020-04-01")).rejects.toThrow(/Only 0 Paint C sold and not yet returned/);
    await buy(item, 3, 1000, "2020-04-02");
    await sell(item, 2, 1500, "2020-04-03");
    await counter(1, "2020-04-04");
    await expect(counter(2, "2020-04-05")).rejects.toThrow(/Only 1 Paint C sold and not yet returned/);
    await counter(1, "2020-04-05");
  });

  it("A5: a return of a known sale goes to that customer, at no more than the sale price", async () => {
    const item = await newItem("Paint D");
    const other = (
      await rpc(f.db, "save_person", f.org, { id: uid(), name: "Other customer", kind: "customer" })
    ).id as string;
    await buy(item, 5, 1000, "2020-05-01");
    const credit = await sell(item, 2, 15000, "2020-05-02", { person_id: f.people.customer as string });
    const back = (sale: string, person: Record<string, string>, unit_price: number) =>
      f.post(
        "sale_return",
        { items: [{ item_id: item, qty: 1, unit_price }], sale_id: sale, ...person },
        "2020-05-03",
      );
    await expect(back(credit.id, { person_id: other as string }, 15000)).rejects.toThrow(
      /must go to the customer on sale #/,
    );
    await expect(back(credit.id, { person_id: f.people.customer as string }, 90000)).rejects.toThrow(
      /cannot be more than Rs 150.00, the price on sale #/,
    );
    await back(credit.id, { person_id: f.people.customer as string }, 15000);
    const cash = await sell(item, 1, 15000, "2020-05-02");
    await expect(back(cash.id, { person_id: other as string }, 15000)).rejects.toThrow(/was a cash sale/);
    await back(cash.id, { money_account_id: f.byRole.cash! }, 14000);
  });
});

describe("owner-only actions and the reopen record (database)", () => {
  let f: Fixture;
  const asRole = async (role: "owner" | "staff") => {
    await f.db.exec("reset role");
    await f.db.query("update public.members set role=$3 where org_id=$1 and user_id=$2", [
      f.org,
      f.userA,
      role,
    ]);
    await signIn(f.db, f.userA, "aal2");
  };
  beforeAll(async () => {
    f = await fixture();
    await signIn(f.db, f.userA, "aal2");
  });
  afterAll(async () => {
    await f?.db.close();
  });

  it("staff can post but cannot delete, restore, close or reopen", async () => {
    await asRole("staff");
    const e = await f.post(
      "expense",
      { amount: 5000, expense_account_id: f.byCode[5020], money_account_id: f.byRole.cash },
      "2020-06-01",
    );
    const v = (await f.get(e.id)).edit_version;
    await expect(rpc(f.db, "delete_entry", f.org, e.id, v, uid())).rejects.toMatchObject({
      hint: "forbidden",
    });
    await expect(rpc(f.db, "close_books", f.org, "2020-06-30", uid())).rejects.toMatchObject({
      hint: "forbidden",
    });
    await asRole("owner");
    await rpc(f.db, "delete_entry", f.org, e.id, v, uid());
    await asRole("staff");
    await expect(rpc(f.db, "restore_entry", f.org, e.id, uid())).rejects.toMatchObject({ hint: "forbidden" });
    await asRole("owner");
    await rpc(f.db, "close_books", f.org, "2020-06-30", uid());
    await asRole("staff");
    await expect(rpc(f.db, "reopen_books", f.org, uid())).rejects.toMatchObject({ hint: "forbidden" });
    await asRole("owner");
  });

  it("reopening the books is recorded in history with who did it", async () => {
    const closing = (
      await f.db.query<{ entry_id: string }>(
        "select entry_id from public.closings where org_id=$1 order by through desc limit 1",
        [f.org],
      )
    ).rows[0]!.entry_id;
    await rpc(f.db, "reopen_books", f.org, uid());
    const rows = (
      await f.db.query<{ action: string; actor: string }>(
        "select action, actor from public.entry_history where entry_id=$1 order by id",
        [closing],
      )
    ).rows;
    expect(rows.map(r => r.action)).toEqual(["create", "delete"]);
    expect(rows[1]!.actor).toBe(f.userA);
  });
});

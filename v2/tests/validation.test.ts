import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DAY, fixture, rpc, uid, type Fixture } from "./fixture";

describe("posting validation, atomicity and replay", () => {
  let f: Fixture;
  beforeAll(async () => {
    f = await fixture();
  });
  afterAll(async () => {
    await f?.db.close();
  });
  async function rejected(kind: string, input: unknown, hint: string, date = DAY, extras = {}) {
    const before = await f.balances();
    const count = (await f.db.query("select count(*) n from public.entries")).rows;
    const feed = (await rpc(f.db, "pull_changes", f.org, 0, 1000)).cursor;
    await expect(f.post(kind, input, date, extras)).rejects.toMatchObject({ code: "P0001", hint });
    expect(await f.balances()).toEqual(before);
    expect((await f.db.query("select count(*) n from public.entries")).rows).toEqual(count);
    expect((await rpc(f.db, "pull_changes", f.org, 0, 1000)).cursor).toBe(feed);
  }
  it.each([null, 0, -1, 0.5, "100", 100000000000, 9007199254740992])(
    "rejects invalid amount %s without saving",
    async amount => {
      await rejected("owner_in", { amount, money_account_id: f.byRole.cash }, "amount");
    },
  );
  it("accepts maximum integer paisa exactly", async () => {
    const e = await f.post("owner_in", { amount: 99999999999, money_account_id: f.byRole.cash });
    expect(e.amount).toBe(99999999999);
    expect(e.lines.find((l: any) => l.debit > 0).debit).toBe(99999999999);
  });
  it.each([null, 0, -1, "1", 0.0001, 10000000])("rejects invalid unsigned quantity %s", async qty => {
    await rejected(
      "purchase",
      { items: [{ item_id: f.item, qty, unit_cost: 10 }], money_account_id: f.byRole.cash },
      "qty",
    );
  });
  it.each([0, 0.0001, -10000000, "2"])("rejects invalid signed quantity %s", async qty => {
    await rejected("stock_adjust", { item_id: f.item, qty }, "qty");
  });
  it("requires item arrays, positive sale total and valid numeric prices", async () => {
    for (const items of [null, {}, []])
      await rejected("purchase", { items, money_account_id: f.byRole.cash }, "item");
    await rejected("sale", { items: [], money_account_id: f.byRole.cash }, "amount");
    await f.post("purchase", {
      items: [{ item_id: f.item, qty: 5, unit_cost: 100 }],
      money_account_id: f.byRole.cash,
    });
    await rejected(
      "sale",
      { items: [{ item_id: f.item, qty: 1, unit_price: 0 }], money_account_id: f.byRole.cash },
      "amount",
    );
    for (const unit_cost of [null, -1, 1.1, "1"])
      await rejected(
        "purchase",
        { items: [{ item_id: f.item, qty: 1, unit_cost }], money_account_id: f.byRole.cash },
        "amount",
      );
    await rejected(
      "purchase",
      {
        items: [{ item_id: f.item, qty: 9999999.999, unit_cost: 99999999999 }],
        money_account_id: f.byRole.cash,
      },
      "amount",
    );
    await rejected(
      "sale",
      {
        amount: 99999999999,
        income_account_id: f.byCode[4010],
        items: [{ item_id: f.item, qty: 1, unit_price: 1 }],
        money_account_id: f.byRole.cash,
      },
      "amount",
    );
    await rejected(
      "purchase",
      { items: [{ item_id: uid(), qty: 1, unit_cost: 10 }], money_account_id: f.byRole.cash },
      "item",
    );
    await rejected("owner_in", null, "invalid");
  });
  it.each([null, "1999-12-31", "not-a-date", "2020-02-30", "2999-01-01"])(
    "validates dates %s",
    async date => {
      await rejected(
        "owner_in",
        { amount: 1, money_account_id: f.byRole.cash },
        date === "2999-01-01" ? "date_future" : "date",
        date as string,
      );
    },
  );
  it("enforces kind, UUID, memo and category validation", async () => {
    await rejected("close", {}, "kind");
    await rejected("unknown", {}, "kind");
    await rejected("owner_in", { amount: 1, money_account_id: "bad" }, "invalid");
    await rejected("owner_in", { amount: 1, money_account_id: f.byRole.cash }, "invalid", DAY, { id: "bad" });
    await rejected("owner_in", { amount: 1, money_account_id: f.byRole.cash }, "memo", DAY, {
      memo: "x".repeat(201),
    });
    await rejected("owner_in", { amount: 1, money_account_id: f.byRole.cash }, "invalid", DAY, {
      device_id: "x".repeat(65),
    });
    await rejected("sale", { amount: 1, money_account_id: f.byRole.cash }, "account");
    await rejected(
      "sale",
      { amount: 1, income_account_id: f.byRole.cash, money_account_id: f.byRole.cash },
      "account",
    );
    await rejected(
      "expense",
      { amount: 1, expense_account_id: f.byRole.cogs, money_account_id: f.byRole.cash },
      "account",
    );
  });
  it("enforces money account, person kind and credit customer", async () => {
    await rejected("owner_in", { amount: 1, money_account_id: f.byCode[4010] }, "money_account");
    await rejected("owner_in", { amount: 1 }, "money_account");
    await rejected(
      "transfer",
      { amount: 1, from_account_id: f.byRole.cash, to_account_id: f.byRole.cash },
      "money_account",
    );
    await rejected(
      "receive",
      { amount: 1, money_account_id: f.byRole.cash, person_id: f.people.supplier },
      "person",
    );
    await rejected(
      "loan_in",
      { amount: 1, money_account_id: f.byRole.cash, person_id: f.people.customer },
      "person",
    );
    await rejected("sale", { amount: 1, income_account_id: f.byCode[4010] }, "person");
    await rejected("expense", { amount: 1, expense_account_id: f.byCode[5020] }, "person");
  });
  it("validates opening account exclusions, sides and control/person rules", async () => {
    for (const account of [
      f.byRole.capital,
      f.byRole.profit,
      f.byRole.inventory,
      f.byRole.cogs,
      f.byCode[4010],
      f.byCode[5020],
    ])
      await rejected("opening", { account_id: account, amount: 1 }, "account");
    await rejected("opening", { account_id: f.byRole.receivable, amount: 1 }, "person");
    await rejected(
      "opening",
      { account_id: f.byRole.cash, person_id: f.people.customer, amount: 1 },
      "person",
    );
    await rejected("opening", { account_id: f.byRole.cash, amount: 1, side: "wrong" }, "invalid");
    await rejected("opening", { item_id: f.item, qty: 1 }, "amount");
    await rejected("opening", { item_id: f.item, qty: -1, unit_cost: 1 }, "qty");
  });
  it("validates journal line count, sides, inventory, balancing and persons", async () => {
    const cash = { account_id: f.byRole.cash, debit: 100, credit: 0 };
    const income = { account_id: f.byCode[4010], debit: 0, credit: 100 };
    for (const lines of [null, {}, [], [cash], Array(61).fill(cash)])
      await rejected("journal", { lines }, "invalid");
    for (const [debit, credit] of [
      [0, 0],
      [100, 100],
      [-1, 0],
      [0.1, 0],
    ])
      await rejected("journal", { lines: [{ ...cash, debit, credit }, income] }, "amount");
    await rejected("journal", { lines: [{ ...cash, account_id: f.byRole.inventory }, income] }, "account");
    await rejected("journal", { lines: [{ ...cash, person_id: f.people.customer }, income] }, "person");
    await rejected("journal", { lines: [{ ...cash, account_id: f.byRole.receivable }, income] }, "person");
    await rejected("journal", { lines: [cash, { ...income, credit: 99 }] }, "unbalanced");
    await expect(f.post("journal", { lines: [cash, { ...income, credit: 99 }] })).rejects.toMatchObject({
      message: "Debits and credits differ by Rs 0.01",
    });
  });
  it("rejects a negative person balance atomically, including on edit/delete", async () => {
    await rejected(
      "journal",
      {
        lines: [
          { account_id: f.byRole.cash, debit: 1, credit: 0 },
          { account_id: f.byRole.receivable, person_id: f.people.customer, debit: 0, credit: 1 },
        ],
      },
      "below_zero",
    );
    const opening = await f.post(
      "opening",
      { account_id: f.byRole.receivable, person_id: f.people.customer, amount: 100 },
      "2020-01-01",
    );
    const journal = await f.post(
      "journal",
      {
        lines: [
          { account_id: f.byRole.cash, debit: 100, credit: 0 },
          { account_id: f.byRole.receivable, person_id: f.people.customer, debit: 0, credit: 100 },
        ],
      },
      "2020-01-02",
    );
    const before = await f.balances();
    await expect(
      rpc(f.db, "delete_entry", f.org, opening.id, opening.edit_version, uid()),
    ).rejects.toMatchObject({ hint: "below_zero" });
    await expect(
      f.edit(opening, {
        input: { account_id: f.byRole.receivable, person_id: f.people.customer, amount: 99 },
      }),
    ).rejects.toMatchObject({ hint: "below_zero" });
    expect(await f.balances()).toEqual(before);
    expect((await f.get(journal.id)).deleted_at).toBeNull();
  });
  it.each([
    ["receivable", "customer", "cr"],
    ["supplier_advance", "supplier", "cr"],
    ["payable", "supplier", "dr"],
    ["customer_advance", "customer", "dr"],
    ["loan", "lender", "dr"],
  ])("prevents negative %s in its normal direction", async (role, kind, side) => {
    const person = (await rpc(f.db, "save_person", f.org, { id: uid(), name: `Negative ${role}`, kind })).id;
    await rejected(
      "opening",
      { account_id: f.byRole[role], person_id: person, amount: 1, side },
      "below_zero",
    );
  });
  it("accepts the date lower bound and memo/device length boundaries", async () => {
    const e = await f.post("owner_in", { amount: 1, money_account_id: f.byRole.cash }, "2000-01-01", {
      memo: "x".repeat(200),
      device_id: "x".repeat(64),
    });
    expect(e.date).toBe("2000-01-01");
    expect(e.memo).toHaveLength(200);
    expect(e.device_id).toHaveLength(64);
  });
  it("post, update and delete retries return their first response and reject key reuse", async () => {
    const p = {
      id: uid(),
      kind: "owner_in",
      date: DAY,
      input: { amount: 100, money_account_id: f.byRole.cash },
    };
    const e = await rpc(f.db, "post_entry", f.org, p);
    expect(await rpc(f.db, "post_entry", f.org, p)).toEqual(e);
    await expect(rpc(f.db, "post_entry", f.org, { ...p, memo: "different" })).rejects.toMatchObject({
      hint: "idempotency",
    });
    expect((await f.db.query("select count(*)::int n from public.entries where id=$1", [e.id])).rows).toEqual(
      [{ n: 1 }],
    );
    const edit = {
      id: e.id,
      op_id: uid(),
      version: e.edit_version,
      date: DAY,
      memo: "edited",
      input: p.input,
    };
    const updated = await rpc(f.db, "update_entry", f.org, edit);
    expect(await rpc(f.db, "update_entry", f.org, edit)).toEqual(updated);
    await expect(rpc(f.db, "update_entry", f.org, { ...edit, memo: "other" })).rejects.toMatchObject({
      hint: "idempotency",
    });
    await expect(rpc(f.db, "update_entry", f.org, { ...edit, op_id: uid() })).rejects.toMatchObject({
      hint: "conflict",
    });
    await expect(f.edit(updated, { kind: "owner_out" })).rejects.toMatchObject({ hint: "kind" });
    const op = uid();
    const deleted = await rpc(f.db, "delete_entry", f.org, e.id, updated.edit_version, op);
    expect(await rpc(f.db, "delete_entry", f.org, e.id, updated.edit_version, op)).toEqual(deleted);
    await expect(rpc(f.db, "delete_entry", f.org, e.id, updated.edit_version + 1, op)).rejects.toMatchObject({
      hint: "idempotency",
    });
    await expect(f.edit(e, {})).rejects.toMatchObject({ hint: "not_found" });
    await expect(rpc(f.db, "delete_entry", f.org, uid(), 1, uid())).rejects.toMatchObject({
      hint: "not_found",
    });
    await expect(rpc(f.db, "restore_entry", f.org, uid(), uid())).rejects.toMatchObject({
      hint: "not_found",
    });
    await expect(rpc(f.db, "restore_entry", f.org, e.id, null)).rejects.toMatchObject({ hint: "invalid" });
  });
});

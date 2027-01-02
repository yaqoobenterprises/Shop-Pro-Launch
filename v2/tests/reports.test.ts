import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DAY, fixture, rpc, report, uid, type Fixture } from "./fixture";

describe("reports, closing locks and sync", () => {
  let f: Fixture;
  beforeAll(async () => {
    f = await fixture();
  });
  afterAll(async () => {
    await f?.db.close();
  });
  it("reports exact account/person balances and ledger openings, with debit-positive combined controls", async () => {
    const c = f.people.customer;
    await f.post("sale", { amount: 10000, income_account_id: f.byCode[4010], person_id: c }, "2020-01-01");
    await f.post("receive", { amount: 3000, money_account_id: f.byRole.cash, person_id: c }, "2020-02-01");
    await f.post("receive", { amount: 9000, money_account_id: f.byRole.cash, person_id: c }, "2020-03-01");
    const balances = await report(f.db, "account_balances", f.org, "2020-02-02");
    expect(balances.find(a => a.role === "receivable")!.balance).toBe(7000);
    expect(balances.find(a => a.code === 4010)!.balance).toBe(10000);
    expect(await report(f.db, "person_balances", f.org, "2020-02-02")).toEqual([
      { person_id: c, account_id: f.byRole.receivable, balance: 7000 },
    ]);
    expect(await report(f.db, "person_balances", f.org, "2020-03-02")).toEqual([
      { person_id: c, account_id: f.byRole.customer_advance, balance: 2000 },
    ]);
    const ledger = await report(f.db, "ledger", f.org, f.byRole.receivable, c, "2020-02-01", "2020-03-01");
    expect(ledger[0]).toMatchObject({ entry_id: null, debit: 10000, credit: 0, balance: 10000 });
    expect(ledger.map(l => l.balance)).toEqual([10000, 7000, 0]);
    const combined = await report(f.db, "ledger", f.org, null, c, "2020-02-01", "2020-03-01");
    expect(combined.map(l => l.balance)).toEqual([10000, 7000, 0, -2000]);
    const liability = await report(f.db, "ledger", f.org, f.byRole.customer_advance, c, "2020-03-02", DAY);
    expect(liability[0]).toMatchObject({ entry_id: null, debit: 0, credit: 2000, balance: 2000 });
    const cash = await report(f.db, "ledger", f.org, f.byRole.cash, null, "2020-01-01", DAY);
    expect(cash.at(-1)!.balance).toBe(12000);
    await expect(report(f.db, "ledger", f.org, null, null, DAY, DAY)).rejects.toMatchObject({
      hint: "person",
    });
  });
  it("FIFO ageing leaves newest charges in the exact 30/60/90-day buckets for customers and suppliers", async () => {
    for (const kind of ["customer", "supplier"]) {
      const p = await rpc(f.db, "save_person", f.org, { id: uid(), name: `Ageing ${kind}`, kind });
      for (const [date, amount] of [
        ["2020-02-29", 1000],
        ["2020-03-01", 2000],
        ["2020-03-30", 3000],
        ["2020-03-31", 4000],
        ["2020-04-29", 5000],
        ["2020-04-30", 6000],
        ["2020-05-30", 7000],
      ] as const) {
        await f.post(
          kind === "customer" ? "sale" : "expense",
          {
            amount,
            person_id: p.id,
            ...(kind === "customer"
              ? { income_account_id: f.byCode[4010] }
              : { expense_account_id: f.byCode[5020] }),
          },
          date,
        );
      }
      const payment = kind === "customer" ? "receive" : "pay";
      await f.post(payment, { amount: 1500, person_id: p.id, money_account_id: f.byRole.cash }, "2020-05-30");
      const rows = await report(
        f.db,
        "ageing",
        f.org,
        kind === "customer" ? "receivable" : "payable",
        "2020-05-30",
      );
      expect(rows.find(r => r.person_id === p.id)).toEqual({
        person_id: p.id,
        total: 26500,
        d0_30: 13000,
        d31_60: 9000,
        d61_90: 4500,
        d90_plus: 0,
      });
    }
    await expect(report(f.db, "ageing", f.org, "cash", DAY)).rejects.toMatchObject({ hint: "account" });
  });
  it("stock card and historical on-hand show opening and running quantity/value", async () => {
    await f.post(
      "purchase",
      { items: [{ item_id: f.item, qty: 10, unit_cost: 101 }], money_account_id: f.byRole.cash },
      "2020-01-01",
    );
    await f.post(
      "sale",
      { items: [{ item_id: f.item, qty: 3, unit_price: 200 }], money_account_id: f.byRole.cash },
      "2020-02-01",
    );
    await f.post("stock_adjust", { item_id: f.item, qty: 1 }, "2020-02-02");
    const card = await report(f.db, "stock_card", f.org, f.item, "2020-02-01", "2020-02-02");
    expect(card.map(r => [r.qty, r.value, r.running_qty, r.running_value])).toEqual([
      ["10.000", 1010, "10.000", 1010],
      ["-3.000", -303, "7.000", 707],
      ["1.000", 101, "8.000", 808],
    ]);
    expect(card[0]!.entry_id).toBeNull();
    expect((await report(f.db, "stock_on_hand", f.org, "2020-01-01"))[0]!).toMatchObject({
      item_id: f.item,
      qty: "10.000",
      value: 1010,
      unit_cost: "101.0000000000000000",
    });
    const stock = (await report(f.db, "stock_on_hand", f.org, "2020-02-02"))[0]!;
    expect([stock.qty, stock.value, Number(stock.unit_cost)]).toEqual(["8.000", 808, 101]);
  });
  it("close/reopen preserve P&L, enforce both edit dates and all delete/restore locks, and handle prior closes", async () => {
    const sale = await f.post(
      "sale",
      { amount: 10000, income_account_id: f.byCode[4010], money_account_id: f.byRole.cash },
      "2020-06-01",
    );
    await f.post(
      "expense",
      { amount: 2500, expense_account_id: f.byCode[5020], money_account_id: f.byRole.cash },
      "2020-06-02",
    );
    const deleted = await f.post("owner_in", { amount: 1, money_account_id: f.byRole.cash }, "2020-06-02");
    await rpc(f.db, "delete_entry", f.org, deleted.id, deleted.edit_version, uid());
    const pnl = await report(f.db, "profit_and_loss", f.org, "2020-01-01", "2020-06-02");
    const op = uid();
    const close = await rpc(f.db, "close_books", f.org, "2020-06-02", op);
    expect(await rpc(f.db, "close_books", f.org, "2020-06-02", op)).toEqual(close);
    await expect(rpc(f.db, "close_books", f.org, "2020-06-03", op)).rejects.toMatchObject({
      hint: "idempotency",
    });
    const balances = await report(f.db, "account_balances", f.org, "2020-06-02");
    expect(balances.filter(a => ["income", "expense"].includes(a.type)).every(a => a.balance === 0)).toBe(
      true,
    );
    const profit = pnl.reduce((s, r) => s + (r.type === "income" ? 1 : -1) * Number(r.amount), 0);
    expect(Number(balances.find(a => a.role === "profit")!.balance)).toBe(profit);
    expect(await report(f.db, "profit_and_loss", f.org, "2020-01-01", "2020-06-02")).toEqual(pnl);
    for (const date of ["2020-06-01", "2020-06-02"])
      await expect(
        f.post("owner_in", { amount: 1, money_account_id: f.byRole.cash }, date),
      ).rejects.toMatchObject({ hint: "date_locked", message: "Books are closed through 02 Jun 2020" });
    await expect(f.edit(sale, { date: "2020-06-03" })).rejects.toMatchObject({ hint: "date_locked" });
    await expect(rpc(f.db, "delete_entry", f.org, sale.id, sale.edit_version, uid())).rejects.toMatchObject({
      hint: "date_locked",
    });
    await expect(rpc(f.db, "restore_entry", f.org, deleted.id, uid())).rejects.toMatchObject({
      hint: "date_locked",
    });
    await expect(f.edit(close, { memo: "No" })).rejects.toMatchObject({ hint: "locked" });
    await expect(rpc(f.db, "delete_entry", f.org, close.id, close.edit_version, uid())).rejects.toMatchObject(
      { hint: "locked" },
    );
    const later = await f.post(
      "sale",
      { amount: 100, income_account_id: f.byCode[4010], money_account_id: f.byRole.cash },
      "2020-06-03",
    );
    await expect(f.edit(later, { date: "2020-06-01" })).rejects.toMatchObject({ hint: "date_locked" });
    const second = await rpc(f.db, "close_books", f.org, "2020-06-03", uid());
    expect(second.lines.filter((l: any) => l.account_id === f.byRole.profit)).toMatchObject([
      { debit: 0, credit: 100 },
    ]);
    const reopen = uid();
    const removed = await rpc(f.db, "reopen_books", f.org, reopen);
    expect(removed.id).toBe(second.id);
    expect(removed.deleted_at).toBeTruthy();
    expect(removed.lines).toEqual([]);
    expect(await rpc(f.db, "reopen_books", f.org, reopen)).toEqual(removed);
    expect((await rpc(f.db, "pull_changes", f.org, 0, 1000)).organization.lock_date).toBe("2020-06-02");
    await rpc(f.db, "reopen_books", f.org, uid());
    expect((await rpc(f.db, "pull_changes", f.org, 0, 1000)).organization.lock_date).toBeNull();
    expect(
      (await report(f.db, "account_balances", f.org, "2020-06-03")).find(a => a.role === "profit")!.balance,
    ).toBe(0);
    await expect(rpc(f.db, "restore_entry", f.org, second.id, uid())).rejects.toMatchObject({
      hint: "locked",
    });
    await expect(rpc(f.db, "reopen_books", f.org, uid())).rejects.toMatchObject({ hint: "not_closed" });
    await expect(rpc(f.db, "close_books", f.org, "2999-01-01", uid())).rejects.toMatchObject({
      hint: "date_future",
    });
  });
  it("loss closing debits profit and empty period closes remain balanced", async () => {
    const c = await rpc<string>(f.db, "create_organization", "Loss business", "Owner A");
    const accounts = await report(f.db, "account_balances", c, DAY);
    const rent = accounts.find(a => a.code === 5020)!.account_id,
      cash = accounts.find(a => a.role === "cash")!.account_id,
      profit = accounts.find(a => a.role === "profit")!.account_id;
    await rpc(f.db, "post_entry", c, {
      id: uid(),
      kind: "expense",
      date: DAY,
      input: { amount: 12345, expense_account_id: rent, money_account_id: cash },
    });
    const close = await rpc(f.db, "close_books", c, DAY, uid());
    expect(close.lines.find((l: any) => l.account_id === profit)).toMatchObject({ debit: 12345, credit: 0 });
    const empty = await rpc(f.db, "close_books", c, "2020-06-16", uid());
    expect(empty.lines).toEqual([]);
    await rpc(f.db, "reopen_books", c, uid());
    await rpc(f.db, "reopen_books", c, uid());
    expect((await report(f.db, "profit_and_loss", c, DAY, DAY)).find(a => a.code === 5020)!.amount).toBe(
      12345,
    );
  });
  it("sync pages advance safely, hydrate latest unique states and include delete/restore tombstones", async () => {
    const e = await f.post("owner_in", { amount: 12, money_account_id: f.byRole.cash });
    const page = await rpc(f.db, "pull_changes", f.org, 0, 1);
    expect(page.more).toBe(true);
    expect(page.organization.id).toBe(f.org);
    let cursor = 0;
    const seen = new Map<string, any>();
    let pages = 0;
    do {
      const next = await rpc(f.db, "pull_changes", f.org, cursor, 7);
      expect(next.cursor).toBeGreaterThan(cursor);
      for (const entry of next.entries) {
        expect(entry.org_id).toBe(f.org);
        expect(entry.lines).toBeInstanceOf(Array);
        seen.set(entry.id, entry);
      }
      cursor = next.cursor;
      pages++;
      if (!next.more) break;
    } while (pages < 100);
    expect(pages).toBeGreaterThan(1);
    expect(seen.get(e.id).amount).toBe(12);
    const empty = await rpc(f.db, "pull_changes", f.org, cursor, 1000);
    expect(empty).toMatchObject({ cursor, more: false, accounts: [], people: [], items: [], entries: [] });
    const edited = await f.edit(e, { memo: "Latest" });
    await f.edit(edited, { memo: "Final state" });
    const changes = await rpc(f.db, "pull_changes", f.org, cursor, 1000);
    expect(changes.entries).toHaveLength(1);
    expect(changes.entries[0].memo).toBe("Final state");
    const current = await f.get(e.id);
    await rpc(f.db, "delete_entry", f.org, e.id, current.edit_version, uid());
    const removed = await rpc(f.db, "pull_changes", f.org, changes.cursor);
    expect(removed.entries[0].deleted_at).toBeTruthy();
    expect(removed.entries[0].lines).toEqual([]);
    await rpc(f.db, "restore_entry", f.org, e.id, uid());
    const restored = await rpc(f.db, "pull_changes", f.org, removed.cursor);
    expect(restored.entries[0].deleted_at).toBeNull();
    expect(restored.entries[0].lines).toHaveLength(2);
    await expect(rpc(f.db, "pull_changes", f.org, -1)).rejects.toMatchObject({ hint: "invalid" });
  });
});

describe("mixed-ledger invariant", () => {
  let f: Fixture;
  beforeAll(async () => {
    f = await fixture();
  });
  afterAll(async () => {
    await f?.db.close();
  });
  it("trial balance nets exactly zero after each of 300 seeded random entries", async () => {
    let state = 20261220,
      refused = 0;
    const next = () => {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      return state;
    };
    for (let n = 0; n < 300; n++) {
      const amount = 1 + (next() % 100000),
        q = 1 + (next() % 5),
        kind = next() % 12;
      const cash = { money_account_id: f.byRole.cash },
        customer = { person_id: f.people.customer },
        supplier = { person_id: f.people.supplier };
      const choices: [string, unknown][] = [
        ["owner_in", { amount, ...cash }],
        ["owner_out", { amount, ...cash }],
        ["sale", { amount, income_account_id: f.byCode[4010], ...customer }],
        ["receive", { amount, ...cash, ...customer }],
        ["expense", { amount, expense_account_id: f.byCode[5020], ...supplier }],
        ["pay", { amount, ...cash, ...supplier }],
        ["purchase", { items: [{ item_id: f.item, qty: q, unit_cost: amount }], ...supplier }],
        ["sale", { items: [{ item_id: f.item, qty: q, unit_price: amount }], ...cash }],
        ["stock_adjust", { item_id: f.item, qty: q, unit_cost: amount }],
        ["stock_adjust", { item_id: f.item, qty: -q }],
        ["transfer", { amount, from_account_id: f.byRole.cash, to_account_id: f.byCode[1010] }],
        [
          "journal",
          {
            lines: [
              { account_id: f.byRole.cash, debit: amount, credit: 0 },
              { account_id: f.byCode[4020], debit: 0, credit: amount },
            ],
          },
        ],
      ];
      // Sales beyond stock are refused (audit F-001); the books must still balance after every attempt.
      await f.post(...choices[kind]!).catch((e: Error) => {
        if (!/in stock/.test(e.message)) throw e;
        refused++;
      });
      const balances = await f.balances();
      expect(
        balances.reduce((s, a) => s + BigInt(a.debit) - BigInt(a.credit), 0n),
        `entry ${n + 1}`,
      ).toBe(0n);
    }
    expect(refused).toBeGreaterThan(0);
    expect((await f.db.query("select count(*)::int n from public.entries")).rows).toEqual([
      { n: 300 - refused },
    ]);
    const counts = (await f.db.query<any>("select kind,count(*)::int n from public.entries group by kind"))
      .rows;
    expect(counts).toHaveLength(10);
  });
});

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DAY, fixture, rpc, report, uid, type Fixture } from "./fixture";
import { signIn } from "./setup";

describe("chronology, rounding and database helper boundaries", () => {
  let f: Fixture;
  beforeAll(async () => {
    f = await fixture();
  });
  afterAll(async () => {
    await f?.db.close();
  });
  it("fractional average cost clears the remaining paisa; stock adjustment null cost uses the average", async () => {
    const item = f.item;
    await f.post("purchase", {
      items: [
        { item_id: item, qty: 1, unit_cost: 2 },
        { item_id: item, qty: 2, unit_cost: 0 },
      ],
      money_account_id: f.byRole.cash,
    });
    const first = await f.post("sale", {
      items: [{ item_id: item, qty: 1, unit_price: 100 }],
      money_account_id: f.byRole.cash,
    });
    expect((await f.lines(first.id)).find(l => l[0] === 5000)?.[1]).toBe(1);
    const last = await f.post("sale", {
      items: [{ item_id: item, qty: 2, unit_price: 100 }],
      money_account_id: f.byRole.cash,
    });
    expect((await f.lines(last.id)).find(l => l[0] === 5000)?.[1]).toBe(1);
    expect((await report(f.db, "stock_on_hand", f.org, DAY))[0]!).toMatchObject({ qty: "0.000", value: 0 });
    const gain = await f.post("stock_adjust", { item_id: item, qty: 0.5, unit_cost: null });
    expect(await f.lines(gain.id)).toEqual([
      [1200, 1, 0, null, item, "0.500"],
      [5000, 0, 1, null, null, null],
    ]);
    const free = await f.post("purchase", {
      items: [{ item_id: item, qty: 0.001, unit_cost: 0 }],
      money_account_id: f.byRole.cash,
    });
    expect(await f.lines(free.id)).toEqual([[1200, 0, 0, null, item, "0.001"]]);
  });
  it("same-item repetitions preserve each stock-card movement and each ledger line in stable order", async () => {
    const item = (
      await rpc(f.db, "save_item", f.org, { id: uid(), name: "Repeated", income_account_id: f.byCode[4010] })
    ).id;
    const e = await f.post("purchase", {
      items: [
        { item_id: item, qty: 1, unit_cost: 100 },
        { item_id: item, qty: 2, unit_cost: 200 },
      ],
      money_account_id: f.byRole.cash,
    });
    const card = await report(f.db, "stock_card", f.org, item, DAY, DAY);
    expect(card.map(r => [r.qty, r.running_qty, r.running_value])).toEqual([
      ["0", "0", 0],
      ["1.000", "1.000", 100],
      ["2.000", "3.000", 500],
    ]);
    const ledger = await report(f.db, "ledger", f.org, f.byRole.inventory, null, DAY, DAY);
    expect(ledger.filter(l => l.entry_id === e.id).map(l => [l.debit, l.balance])).toEqual([
      [100, 101],
      [400, 501],
    ]);
  });
  it("changing a sale person rebuilds both old and new chains", async () => {
    const a = (await rpc(f.db, "save_person", f.org, { id: uid(), kind: "customer", name: "Old person" })).id;
    const b = (await rpc(f.db, "save_person", f.org, { id: uid(), kind: "customer", name: "New person" })).id;
    const sale = await f.post(
      "sale",
      { amount: 100, person_id: a, income_account_id: f.byCode[4010] },
      "2020-01-01",
    );
    const receive = await f.post(
      "receive",
      { amount: 100, person_id: a, money_account_id: f.byRole.cash },
      "2020-01-02",
    );
    await f.edit(sale, { input: { amount: 100, person_id: b, income_account_id: f.byCode[4010] } });
    expect(await f.lines(receive.id)).toEqual([
      [1000, 100, 0, null, null, null],
      [2150, 0, 100, a, null, null],
    ]);
    expect(await report(f.db, "person_balances", f.org, "2020-01-02")).toEqual(
      expect.arrayContaining([
        { person_id: a, account_id: f.byRole.customer_advance, balance: 100 },
        { person_id: b, account_id: f.byRole.receivable, balance: 100 },
      ]),
    );
  });
  it("journal person references rebuild later payment splits and enforce historical nonnegative controls", async () => {
    const c = (await rpc(f.db, "save_person", f.org, { id: uid(), kind: "customer", name: "Journal chain" }))
      .id;
    const receipt = await f.post(
      "receive",
      { amount: 100, person_id: c, money_account_id: f.byRole.cash },
      "2020-01-03",
    );
    const journal = await f.post(
      "journal",
      {
        lines: [
          { account_id: f.byRole.receivable, person_id: c, debit: 100, credit: 0 },
          { account_id: f.byRole.capital, debit: 0, credit: 100 },
        ],
      },
      "2020-01-01",
    );
    expect(await f.lines(receipt.id)).toEqual([
      [1000, 100, 0, null, null, null],
      [1100, 0, 100, c, null, null],
    ]);
    await rpc(f.db, "delete_entry", f.org, journal.id, journal.edit_version, uid());
    expect(await f.lines(receipt.id)).toEqual([
      [1000, 100, 0, null, null, null],
      [2150, 0, 100, c, null, null],
    ]);
    await rpc(f.db, "restore_entry", f.org, journal.id, uid());
    expect(await f.lines(receipt.id)).toEqual([
      [1000, 100, 0, null, null, null],
      [1100, 0, 100, c, null, null],
    ]);
  });
  it("queued duplicate requests return one entry and failed calls do not consume entry numbers", async () => {
    const p = {
      id: uid(),
      kind: "owner_in",
      date: DAY,
      input: { amount: 100, money_account_id: f.byRole.cash },
    };
    const copies = await Promise.all(Array.from({ length: 5 }, () => rpc(f.db, "post_entry", f.org, p)));
    expect(copies.every(c => JSON.stringify(c) === JSON.stringify(copies[0]))).toBe(true);
    await expect(f.post("owner_in", { amount: 0, money_account_id: f.byRole.cash })).rejects.toMatchObject({
      hint: "amount",
    });
    const next = await f.post("owner_in", { amount: 1, money_account_id: f.byRole.cash });
    expect(next.no).toBe(copies[0].no + 1);
    // Structural lock check complements queued replay; PGlite is a single connection.
    const lock = (
      await f.db.query<any>(
        `select prosrc from pg_proc p join pg_namespace n on p.pronamespace=n.oid where n.nspname='private' and p.proname='begin_write'`,
      )
    ).rows[0].prosrc;
    expect(lock).toContain("private.require_member(org)");
    expect(lock).toContain("for update");
  });
  it("unchanged downstream derivations keep versions stable, and same-day numbers determine settlement order", async () => {
    const c = (await rpc(f.db, "save_person", f.org, { id: uid(), name: "Same day", kind: "customer" })).id;
    const sale = await f.post("sale", { amount: 100, income_account_id: f.byCode[4010], person_id: c });
    const receipt = await f.post("receive", { amount: 100, money_account_id: f.byRole.cash, person_id: c });
    expect(await f.lines(receipt.id)).toEqual([
      [1000, 100, 0, null, null, null],
      [1100, 0, 100, c, null, null],
    ]);
    await f.edit(sale, { memo: "Only a note" });
    expect((await f.get(receipt.id)).version).toBe(receipt.version);
    const c2 = (
      await rpc(f.db, "save_person", f.org, { id: uid(), name: "Same day reverse", kind: "customer" })
    ).id;
    await f.post("receive", { amount: 100, money_account_id: f.byRole.cash, person_id: c2 });
    const reverse = await f.post("sale", { amount: 100, income_account_id: f.byCode[4010], person_id: c2 });
    expect(await f.lines(reverse.id)).toEqual([
      [2150, 100, 0, c2, null, null],
      [4010, 0, 100, null, null, null],
    ]);
  });
  it("changing stock items rebuilds both old and new item chains", async () => {
    const a = (
      await rpc(f.db, "save_item", f.org, { id: uid(), name: "Old stock", income_account_id: f.byCode[4010] })
    ).id;
    const b = (
      await rpc(f.db, "save_item", f.org, { id: uid(), name: "New stock", income_account_id: f.byCode[4010] })
    ).id;
    const purchase = await f.post(
      "purchase",
      { items: [{ item_id: a, qty: 2, unit_cost: 123 }], money_account_id: f.byRole.cash },
      "2020-03-01",
    );
    await f.post(
      "purchase",
      { items: [{ item_id: b, qty: 1, unit_cost: 150 }], money_account_id: f.byRole.cash },
      "2020-03-01",
    );
    const old = await f.post(
      "sale",
      { items: [{ item_id: a, qty: 1, unit_price: 200 }], money_account_id: f.byRole.cash },
      "2020-03-02",
    );
    const newer = await f.post(
      "sale",
      { items: [{ item_id: b, qty: 1, unit_price: 200 }], money_account_id: f.byRole.cash },
      "2020-03-02",
    );
    // Moving one unit of the purchase to item B rebuilds both chains: A keeps its cost, B averages 150 and 130.
    await f.edit(purchase, {
      input: {
        items: [
          { item_id: a, qty: 1, unit_cost: 123 },
          { item_id: b, qty: 1, unit_cost: 130 },
        ],
        money_account_id: f.byRole.cash,
      },
    });
    expect((await f.lines(old.id)).find(l => l[0] === 5000)).toEqual([5000, 123, 0, null, null, null]);
    expect((await f.lines(newer.id)).find(l => l[0] === 5000)).toEqual([5000, 140, 0, null, null, null]);
    // Moving all of it to B would leave A's sale without stock: refused (audit F-001).
    await expect(
      f.edit(purchase, {
        input: { items: [{ item_id: b, qty: 2, unit_cost: 123 }], money_account_id: f.byRole.cash },
      }),
    ).rejects.toThrow(/Not enough Old stock in stock/);
  });
  it("helper parsing, positions, timezone and setup errors follow the task contracts", async () => {
    await f.db.exec("reset role");
    try {
      const q = async (sql: string, args: unknown[] = []) => (await f.db.query<any>(sql, args)).rows[0];
      expect(
        await q(
          `select private.j_uuid('{}','id') a, private.j_uuid('{"id":null}','id') b, private.j_uuid('{"id":""}','id') c`,
        ),
      ).toEqual({ a: null, b: null, c: null });
      await expect(q(`select private.j_uuid('{"id":"invalid"}','id')`)).rejects.toMatchObject({
        hint: "invalid",
      });
      expect(
        await q(
          `select private.j_qty('{"qty":9999999.999}','qty',false) q,private.j_qty('{"qty":-0.001}','qty',true) n`,
        ),
      ).toEqual({ q: "9999999.999", n: "-0.001" });
      expect(await q(`select private.rs(123456789) s, private.rs(-101) n`)).toEqual({
        s: "Rs 1,234,567.89",
        n: "Rs -1.01",
      });
      expect(
        (
          await q(
            `select private.today($1) = (now() at time zone timezone)::date ok from public.organizations where id=$1`,
            [f.org],
          )
        ).ok,
      ).toBe(true);
      const e = await q(
        `select * from public.entries where org_id=$1 and kind='owner_in' order by no desc limit 1`,
        [f.org],
      );
      const prior = await q(
        `select private.bal($1,$2,null,$3,$4,null) b, private.bal($1,$2,null,$3,$4,$5) including`,
        [f.org, f.byRole.cash, e.date, e.no, e.id],
      );
      expect(BigInt(prior.including) - BigInt(prior.b)).toBe(1n);
      const empty = uid();
      await f.db.query("insert into public.organizations (id,name) values ($1,$2)", [empty, "Missing chart"]);
      await expect(q(`select private.role_acct($1,'cash')`, [empty])).rejects.toMatchObject({
        hint: "setup",
      });
      await expect(q(`select private.fail('example','Plain message')`)).rejects.toMatchObject({
        code: "P0001",
        hint: "example",
        message: "Plain message",
      });
    } finally {
      await signIn(f.db, f.userA);
    }
  });
  it("the deferred entry balance constraint rejects an unbalanced transaction at commit", async () => {
    const e = await f.post("owner_in", { amount: 10, money_account_id: f.byRole.cash });
    const before = await f.balances();
    await f.db.exec("reset role");
    try {
      await expect(
        f.db.transaction(async tx => {
          await tx.query("update public.entry_lines set debit=11 where entry_id=$1 and debit=10", [e.id]);
          expect(
            (
              await tx.query(
                "select sum(debit-credit)::int delta from public.entry_lines where entry_id=$1",
                [e.id],
              )
            ).rows,
          ).toEqual([{ delta: 1 }]);
        }),
      ).rejects.toMatchObject({ hint: "unbalanced" });
    } finally {
      await signIn(f.db, f.userA);
    }
    expect(await f.balances()).toEqual(before);
  });
  it("sync caps pages at 1000 change records, not the caller requested size", async () => {
    // Repeated master edits exercise deduplication while producing a large feed.
    const p = await rpc(f.db, "save_person", f.org, { id: uid(), name: "Page cap", kind: "customer" });
    const start = (await rpc(f.db, "pull_changes", f.org, 0, 1000)).cursor;
    for (let i = 0; i < 1002; i++) await rpc(f.db, "save_person", f.org, { id: p.id, note: String(i) });
    const page = await rpc(f.db, "pull_changes", f.org, start, 2000);
    const count = (
      await f.db.query<any>(
        "select count(*)::int n from public.sync_changes where org_id=$1 and seq>$2 and seq<=$3",
        [f.org, start, page.cursor],
      )
    ).rows[0].n;
    expect(count).toBe(1000);
    expect(page.more).toBe(true);
    expect(page.people).toHaveLength(1);
    expect(page.people[0].note).toBe("1001");
    expect((await rpc(f.db, "pull_changes", f.org, page.cursor, 2000)).more).toBe(false);
  });
  it("journal totals and closing balances can exceed one line limit without truncation or overflow", async () => {
    const org = await rpc<string>(f.db, "create_organization", "Large balances", "Owner A");
    const chart = await report(f.db, "account_balances", org, DAY);
    const cash = chart.find(a => a.role === "cash")!.account_id,
      income = chart.find(a => a.code === 4010)!.account_id,
      profit = chart.find(a => a.role === "profit")!.account_id;
    const max = 99999999999;
    const journal = await rpc(f.db, "post_entry", org, {
      id: uid(),
      kind: "journal",
      date: DAY,
      input: {
        lines: [
          { account_id: cash, debit: max, credit: 0 },
          { account_id: cash, debit: max, credit: 0 },
          { account_id: income, debit: 0, credit: max },
          { account_id: income, debit: 0, credit: max },
        ],
      },
    });
    expect(journal.amount).toBe(199999999998);
    expect(journal.lines).toHaveLength(4);
    const close = await rpc(f.db, "close_books", org, DAY, uid());
    expect(close.amount).toBe(199999999998);
    expect(close.lines).toHaveLength(4);
    expect(close.lines.filter((l: any) => l.account_id === income).map((l: any) => l.debit)).toEqual([
      max,
      max,
    ]);
    expect(close.lines.filter((l: any) => l.account_id === profit).map((l: any) => l.credit)).toEqual([
      max,
      max,
    ]);
    const balances = await report(f.db, "account_balances", org, DAY);
    expect(balances.find(a => a.account_id === income)!.balance).toBe(0);
    expect(balances.find(a => a.account_id === profit)!.balance).toBe(199999999998);
    expect(balances.reduce((s, a) => s + BigInt(a.debit) - BigInt(a.credit), 0n)).toBe(0n);
  });
});

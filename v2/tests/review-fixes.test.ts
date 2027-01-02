import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { DAY, fixture, rpc, report, uid, type Fixture } from "./fixture";
import { signIn } from "./setup";

describe("review fixes", () => {
  let f: Fixture;
  beforeAll(async () => {
    f = await fixture();
  });
  afterAll(async () => {
    await f?.db.close();
  });
  it("cash-sale person references block a kind change without control-account lines", async () => {
    const e = await f.post("sale", {
      amount: 100,
      person_id: f.people.customer,
      income_account_id: f.byCode[4010],
      money_account_id: f.byRole.cash,
    });
    expect(e.person_ids).toEqual([f.people.customer]);
    expect((await f.lines(e.id)).every(l => l[3] === null)).toBe(true);
    await expect(
      rpc(f.db, "save_person", f.org, { id: f.people.customer, kind: "supplier" }),
    ).rejects.toMatchObject({ hint: "person", message: "This person already has entries" });
    await rpc(f.db, "delete_entry", f.org, e.id, e.edit_version, uid());
    expect((await rpc(f.db, "save_person", f.org, { id: f.people.customer, kind: "supplier" })).kind).toBe(
      "supplier",
    );
    await rpc(f.db, "save_person", f.org, { id: f.people.customer, kind: "customer" });
    const restored = await rpc(f.db, "restore_entry", f.org, e.id, uid());
    expect(restored.person_ids).toEqual([f.people.customer]);
  });
  it("updates cached journal references and rebuilds both old and new people through delete/restore", async () => {
    const a = (await rpc(f.db, "save_person", f.org, { id: uid(), name: "Cache A", kind: "customer" })).id;
    const b = (await rpc(f.db, "save_person", f.org, { id: uid(), name: "Cache B", kind: "customer" })).id;
    const input = (person: string) => ({
      lines: [
        { account_id: f.byRole.receivable, person_id: person, debit: 100, credit: 0 },
        { account_id: f.byRole.capital, debit: 0, credit: 100 },
      ],
    });
    const e = await f.post("journal", input(a), "2020-01-01");
    expect(e.person_id).toBeNull();
    expect(e.person_ids).toEqual([a]);
    const receiptA = await f.post(
      "receive",
      { amount: 100, person_id: a, money_account_id: f.byRole.cash },
      "2020-01-02",
    );
    const receiptB = await f.post(
      "receive",
      { amount: 100, person_id: b, money_account_id: f.byRole.cash },
      "2020-01-02",
    );
    const edited = await f.edit(e, { input: input(b) });
    expect(edited.person_ids).toEqual([b]);
    expect((await f.lines(receiptA.id)).some(l => l[0] === 2150)).toBe(true);
    expect((await f.lines(receiptB.id)).some(l => l[0] === 1100)).toBe(true);
    await rpc(f.db, "delete_entry", f.org, e.id, edited.edit_version, uid());
    expect((await f.lines(receiptB.id)).some(l => l[0] === 2150)).toBe(true);
    await rpc(f.db, "restore_entry", f.org, e.id, uid());
    expect((await f.lines(receiptB.id)).some(l => l[0] === 1100)).toBe(true);
  });
  it("duplicate cross-business entry IDs produce duplicate_id and roll back without consuming a number", async () => {
    const e = await f.post("owner_in", { amount: 1, money_account_id: f.byRole.cash });
    await signIn(f.db, f.userB);
    const p = {
      id: e.id,
      kind: "owner_in",
      date: DAY,
      input: { amount: 1, money_account_id: f.foreignCash },
    };
    await expect(rpc(f.db, "post_entry", f.orgB, p)).rejects.toMatchObject({
      code: "P0001",
      hint: "duplicate_id",
      message: "Try again",
    });
    const next = await rpc(f.db, "post_entry", f.orgB, { ...p, id: uid() });
    expect(next.no).toBe(1);
    await signIn(f.db, f.userA);
    expect((await f.get(e.id)).amount).toBe(1);
  });
  it("all reports return number money while quantities and unit costs remain numeric", async () => {
    const sale = await f.post("sale", {
      amount: 100,
      person_id: f.people.customer,
      income_account_id: f.byCode[4010],
    });
    await f.post("opening", { item_id: f.item, qty: 0.5, unit_cost: 101 });
    const checks: [string, unknown[], string[]][] = [
      ["account_balances", [DAY], ["debit", "credit", "balance"]],
      ["person_balances", [DAY], ["balance"]],
      ["profit_and_loss", [DAY, DAY], ["amount"]],
      ["ledger", [f.byRole.receivable, f.people.customer, DAY, DAY], ["debit", "credit", "balance"]],
      ["ageing", ["receivable", DAY], ["total", "d0_30", "d31_60", "d61_90", "d90_plus"]],
      ["stock_on_hand", [DAY], ["value"]],
      ["stock_card", [f.item, DAY, DAY], ["value", "running_value"]],
    ];
    for (const [name, args, fields] of checks) {
      const rows = await report(f.db, name, f.org, ...args);
      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows)
        for (const field of fields) {
          expect(typeof row[field], `${name}.${field}`).toBe("number");
          expect(Number.isSafeInteger(row[field])).toBe(true);
        }
    }
    const stock = (await report(f.db, "stock_on_hand", f.org, DAY))[0]!;
    expect(stock.qty).toBe("0.500");
    expect(stock.value).toBe(51);
    expect(Number(stock.unit_cost)).toBe(102);
    expect((await f.get(sale.id)).person_ids).toEqual([f.people.customer]);
  });
});

it("upgrades existing live/deleted cash-sale and multi-person journal rows with cached references", async () => {
  const f = await fixture("20261220000005_reports_sync.sql");
  try {
    const cash = await f.post("sale", {
      amount: 100,
      person_id: f.people.customer,
      income_account_id: f.byCode[4010],
      money_account_id: f.byRole.cash,
    });
    const deleted = await f.post("sale", {
      amount: 1,
      person_id: f.people.customer,
      income_account_id: f.byCode[4010],
      money_account_id: f.byRole.cash,
    });
    await rpc(f.db, "delete_entry", f.org, deleted.id, deleted.version, uid());
    const journal = await f.post("journal", {
      lines: [
        { account_id: f.byRole.receivable, person_id: f.people.customer, debit: 10, credit: 0 },
        { account_id: f.byRole.payable, person_id: f.people.supplier, debit: 0, credit: 10 },
      ],
    });
    const before = await f.lines(journal.id);
    await f.db.exec("reset role");
    await f.db.exec(
      readFileSync(
        join(import.meta.dirname, "../supabase/migrations/20261220000006_review_fixes.sql"),
        "utf8",
      ),
    );
    await signIn(f.db, f.userA);
    expect((await f.get(cash.id)).person_ids).toEqual([f.people.customer]);
    expect((await f.get(deleted.id)).person_ids).toEqual([f.people.customer]);
    expect((await f.get(journal.id)).person_ids.sort()).toEqual(
      [f.people.customer, f.people.supplier].sort(),
    );
    expect(await f.lines(journal.id)).toEqual(before);
    const index = (
      await f.db.query<{ indexdef: string }>(
        `select indexdef from pg_indexes where indexname='entries_person_ids_idx'`,
      )
    ).rows[0]!.indexdef;
    expect(index).toContain("USING gin (person_ids)");
    expect(index).toContain("deleted_at IS NULL");
  } finally {
    await f.db.close();
  }
});

it("backdated update of 5,000 entries across 50 customers and 20 items changes only its customer chain in under 2 s", async () => {
  const f = await fixture();
  try {
    const customers = Array.from({ length: 50 }, (_, i) => ({ id: uid(), name: `Speed customer ${i}` }));
    const items = Array.from({ length: 20 }, (_, i) => ({ id: uid(), name: `Speed item ${i}` }));
    // Bulk, balanced test seed: no triggers/constraints are disabled. Seed time is excluded.
    await f.db.exec("reset role");
    await f.db.query(
      `insert into public.people(id,org_id,name,kind) select id,$1,name,'customer' from jsonb_to_recordset($2) as x(id uuid,name text)`,
      [f.org, JSON.stringify(customers)],
    );
    await f.db.query(
      `insert into public.items(id,org_id,name,income_account_id) select id,$1,name,$3 from jsonb_to_recordset($2) as x(id uuid,name text)`,
      [f.org, JSON.stringify(items), f.byCode[4010]],
    );
    const seeds = Array.from({ length: 5000 }, (_, n) => {
      const customer = customers[n % 50]!.id,
        step = Math.floor(n / 50),
        pair = Math.floor(step / 2),
        kind = step % 2 ? "receive" : "sale";
      const item = items[((n % 50) + pair) % 20]!.id;
      const input =
        kind === "receive"
          ? { amount: 101, person_id: customer, money_account_id: f.byRole.cash }
          : n === 0
            ? { amount: 100, person_id: customer, income_account_id: f.byCode[4010] }
            : { items: [{ item_id: item, qty: 1, unit_price: 100 }], person_id: customer };
      return {
        id: uid(),
        no: n + 1,
        kind,
        person: customer,
        item: kind === "sale" && n !== 0 ? item : null,
        pair,
        input,
      };
    });
    await f.db.transaction(async tx => {
      await tx.query(
        `insert into public.entries(id,org_id,no,date,kind,input,person_id,person_ids,item_ids,amount)
        select id,$1,no,'2020-01-01'::date,kind::public.entry_kind,input,person,array[person],case when item is null then '{}'::uuid[] else array[item] end,
        case when kind='sale' then 100 else 101 end from jsonb_to_recordset($2) as x(id uuid,no bigint,kind text,input jsonb,person uuid,item uuid)`,
        [f.org, JSON.stringify(seeds)],
      );
      await tx.query(
        `insert into public.entry_lines(org_id,entry_id,entry_no,date,account_id,person_id,item_id,qty,debit,credit)
        select $1,s.id,s.no,'2020-01-01'::date,l.account,l.person,l.item,l.qty,l.dr,l.cr
        from jsonb_to_recordset($2) as s(id uuid,no bigint,kind text,person uuid,item uuid,pair bigint)
        cross join lateral (
          select $3::uuid account,s.person person,null::uuid item,null::numeric qty,100-s.pair dr,0::bigint cr where s.kind='sale'
          union all select $4,s.person,null,null,s.pair,0 where s.kind='sale' and s.pair>0
          union all select $5,null,null,null,0,100 where s.kind='sale'
          union all select $6,null,s.item,-1,0,0 where s.kind='sale' and s.item is not null
          union all select $7,null,null,null,101,0 where s.kind='receive'
          union all select $3,s.person,null,null,0,100-s.pair where s.kind='receive'
          union all select $4,s.person,null,null,0,s.pair+1 where s.kind='receive'
        ) l`,
        [
          f.org,
          JSON.stringify(seeds),
          f.byRole.receivable,
          f.byRole.customer_advance,
          f.byCode[4010],
          f.byRole.inventory,
          f.byRole.cash,
        ],
      );
      // Opening stock for every item (zero value), so re-derived item sales are covered (audit F-001: no negative stock).
      const stock = items.map((it, n) => ({ id: uid(), no: 5001 + n, item: it.id }));
      await tx.query(
        `insert into public.entries(id,org_id,no,date,kind,input,item_ids,amount)
        select id,$1,no,'2019-01-01'::date,'stock_adjust',jsonb_build_object('item_id',item,'qty',1000,'unit_cost',0),array[item],0 from jsonb_to_recordset($2) as x(id uuid,no bigint,item uuid)`,
        [f.org, JSON.stringify(stock)],
      );
      await tx.query(
        `insert into public.entry_lines(org_id,entry_id,entry_no,date,account_id,item_id,qty,debit,credit)
        select $1,id,no,'2019-01-01'::date,$3,item,1000,0,0 from jsonb_to_recordset($2) as x(id uuid,no bigint,item uuid)`,
        [f.org, JSON.stringify(stock), f.byRole.inventory],
      );
      await tx.query("update private.counters set next_entry_no=5021 where org_id=$1", [f.org]);
    });
    await f.db.exec(
      "analyze public.entries; analyze public.entry_lines; analyze public.people; analyze public.items;",
    );
    await signIn(f.db, f.userA);
    const start = performance.now();
    const edited = await rpc(f.db, "update_entry", f.org, {
      id: seeds[0]!.id,
      op_id: uid(),
      version: 1,
      date: "2019-12-31",
      memo: "",
      input: { ...seeds[0]!.input, amount: 101 },
    });
    const elapsed = performance.now() - start;
    console.info(`5,000-entry backdated update: ${elapsed.toFixed(0)} ms`);
    expect(elapsed).toBeLessThan(2000);
    const versions = (
      await f.db.query<{ id: string; person_id: string; version: number }>(
        "select id,person_id,version from public.entries where org_id=$1",
        [f.org],
      )
    ).rows;
    expect(versions).toHaveLength(5020);
    expect(edited.version).toBe(3);
    for (const row of versions)
      expect(row.version, row.id).toBe(row.id === edited.id ? 3 : row.person_id === customers[0]!.id ? 2 : 1);
    expect((await f.balances()).reduce((s, a) => s + BigInt(a.debit) - BigInt(a.credit), 0n)).toBe(0n);
  } finally {
    await f.db.close();
  }
});

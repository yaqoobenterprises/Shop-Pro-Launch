// Step 3, fast books (20270102090000_fast_books.sql): what the migration adds, its limits, and that it can be undone.
// That no figure changes is proved by the oracle: a short run here, 200 runs in CI on real PostgreSQL (npm run test:pg).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { DAY, fixture, rpc, uid, type Fixture } from "./fixture";
import { BEFORE, compare, migration, sound, undo, type Db } from "./pg/work";
import { freshDb, signIn } from "./setup";

const admin = (db: PGlite, sql: string) => db.exec(`reset role; ${sql}; set role authenticated`);
const one = async <T>(db: PGlite, sql: string) => {
  await db.exec("reset role");
  const r = (await db.query<{ r: T }>(sql)).rows[0]!.r;
  await db.exec("set role authenticated");
  return r;
};
const lines = (db: PGlite) =>
  one<unknown>(db, "select jsonb_agg(to_jsonb(l) order by l.id) r from public.entry_lines l");
/** Everything the database is made of: functions with their rights, tables, columns, indexes, triggers and policies. */
const catalog = (db: PGlite) =>
  one<string[]>(
    db,
    `select jsonb_agg(x order by x) r from (
      select pg_get_functiondef(p.oid) || coalesce(p.proacl::text, '') x from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
      union all select c.oid::regclass || ' ' || c.relkind::text || c.relrowsecurity::text || coalesce(c.relacl::text, '') from pg_class c
        where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace)
      union all select attrelid::regclass || '.' || attname::text || ' ' || format_type(atttypid, atttypmod) || attnotnull::text from pg_attribute join pg_class c on c.oid = attrelid
        where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace) and c.relkind = 'r' and attnum > 0 and not attisdropped
      union all select indexdef from pg_indexes where schemaname in ('public', 'private')
      union all select pg_get_triggerdef(t.oid) || t.tgenabled::text from pg_trigger t where not tgisinternal
      union all select pg_get_constraintdef(c.oid) || c.conname::text from pg_constraint c where c.connamespace in ('public'::regnamespace, 'private'::regnamespace)
      union all select to_jsonb(p)::text from pg_policies p
    ) y`,
  );

describe("the noted positions", () => {
  let f: Fixture;
  beforeAll(async () => {
    f = await fixture();
    await admin(
      f.db,
      `create or replace function private.note_after() returns integer language sql immutable set search_path = '' as $$ select 2 $$`,
    );
    await f.post("purchase", {
      items: [{ item_id: f.item, qty: 100, unit_cost: 500 }],
      money_account_id: f.byRole.cash,
    });
    for (let n = 0; n < 9; n++)
      await f.post("sale", {
        items: [{ item_id: f.item, qty: 1, unit_price: 900 }],
        person_id: f.people.customer,
      });
    await f.post("sale_return", {
      items: [{ item_id: f.item, qty: 1, unit_price: 900 }],
      money_account_id: f.byRole.cash,
    });
  });
  afterAll(async () => {
    await f?.db.close();
  });
  const count = (table: string) => one<number>(f.db, `select count(*)::int r from private.${table}`);

  it.each(["positions", "sold_positions"])(
    "nobody but the database itself reads or writes private.%s",
    async table => {
      expect(await count(table)).toBeGreaterThan(0);
      for (const role of ["public", "anon", "authenticated"])
        for (const right of ["select", "insert", "update", "delete", "truncate", "references", "trigger"])
          expect(
            await one(f.db, `select has_table_privilege('${role}', 'private.${table}', '${right}') r`),
            `${role} ${right}`,
          ).toBe(false);
      for (const sql of [
        `select * from private.${table}`,
        `delete from private.${table}`,
        `insert into private.${table} default values`,
      ])
        await expect(f.db.query(sql)).rejects.toMatchObject({ code: "42501" });
      // Row security without a policy is the second lock: even with the right to read there is nothing to see.
      expect(
        await one(f.db, `select relrowsecurity r from pg_class where oid = 'private.${table}'::regclass`),
      ).toBe(true);
      await f.db.exec(
        `begin; reset role; grant usage on schema private to authenticated; grant select on private.${table} to authenticated; set role authenticated`,
      );
      expect((await f.db.query(`select * from private.${table}`)).rows).toEqual([]);
      await f.db.exec("rollback");
    },
  );
  it("no function of the private schema can be called, but for the two that row security needs", async () => {
    expect(
      await one(
        f.db,
        `select jsonb_agg(distinct proname::text) r from pg_proc p, unnest(array['anon', 'authenticated']) role
          where pronamespace = 'private'::regnamespace and has_function_privilege(role, p.oid, 'execute')`,
      ),
    ).toEqual(["mfa_ok", "my_orgs"]);
  });
  it("a line added, changed or removed takes the later notes of its item or person with it", async () => {
    const later = () =>
      one<number[]>(
        f.db,
        `select jsonb_build_array((select count(*) from private.positions where no > 5), (select count(*) from private.sold_positions where no > 5)) r`,
      );
    const line = `from public.entry_lines where entry_no = 5 and item_id is not null`;
    for (const change of [
      `insert into public.entry_lines (org_id, entry_id, date, entry_no, account_id, item_id, qty, debit, credit) select org_id, entry_id, date, entry_no, account_id, item_id, 1, 1, 0 ${line}`,
      `update public.entry_lines set qty = qty - 1 where id = (select min(id) ${line})`,
      `delete ${line}`,
    ]) {
      const people = `select count(*)::int r from private.positions where no > 5 and subject = '${f.people.customer}'`;
      const before = await later(),
        persons = await one<number>(f.db, people);
      expect(before[0]).toBeGreaterThan(persons);
      expect(before[1]).toBeGreaterThan(0);
      await f.db.exec("begin; reset role");
      await f.db.exec(change);
      expect(await later()).toEqual([persons, 0]);
      await f.db.exec("rollback; set role authenticated");
    }
  });
  it("without any notes the answers are the same", async () => {
    const sale = () => ({
      items: [{ item_id: f.item, qty: 3, unit_price: 900 }],
      person_id: f.people.customer,
    });
    const first = await f.post("sale", sale()),
      want = await f.lines(first.id);
    await admin(f.db, "delete from private.positions; delete from private.sold_positions");
    const second = await f.post("sale", sale());
    expect(await f.lines(second.id)).toEqual(want);
    expect(await count("positions")).toBeGreaterThan(0);
    await f.db.exec("reset role");
    await sound(f.db);
    await f.db.exec("set role authenticated");
  });
  it("the nightly audit finds a note that is wrong", async () => {
    await f.post("sale_return", {
      items: [{ item_id: f.item, qty: 1, unit_price: 900 }],
      money_account_id: f.byRole.cash,
    });
    expect(await count("sold_positions")).toBeGreaterThan(0);
    for (const change of [
      "update private.positions set qty = qty + 1 where subject = (select min(item_id::text)::uuid from public.entry_lines)",
      "update private.positions set value = value + 1",
      "update private.sold_positions set qty = qty + 1",
      "update private.sold_positions set cost = cost + 1",
      "update private.sold_positions set max_price = max_price + 1",
      "update private.sold_positions set prices = '{}'",
      `update private.sold_positions set prices = prices || '{"77": [1, 0]}'`,
    ]) {
      await f.db.exec("begin; reset role");
      await sound(f.db);
      await f.db.exec(change);
      const found = await sound(f.db).catch((e: Error) => e.message);
      expect(found, change).toMatch(/wrong_noted_positions":[1-9]/);
      await f.db.exec("rollback; set role authenticated");
    }
  });
});

describe("a change that is too much for one save", () => {
  let f: Fixture;
  beforeAll(async () => {
    f = await fixture();
  });
  afterAll(async () => {
    await f?.db.close();
  });
  const time = (interval: string) =>
    admin(
      f.db,
      `create or replace function private.save_time() returns interval language sql immutable set search_path = '' as $$ select interval '${interval}' $$`,
    );
  const buy = (date: string, unit_cost = 500) => ({
    date,
    input: { items: [{ item_id: f.item, qty: 50, unit_cost }], money_account_id: f.byRole.cash },
  });
  it("is refused in plain words, changes nothing, and never refuses an entry with nothing after it", async () => {
    const first = await rpc(f.db, "post_entry", f.org, { id: uid(), kind: "purchase", ...buy("2020-06-01") });
    for (let n = 0; n < 3; n++)
      await f.post("sale", {
        items: [{ item_id: f.item, qty: 1, unit_price: 900 }],
        money_account_id: f.byRole.cash,
      });
    const before = await lines(f.db);
    await time("0 seconds");
    const refusal = {
      code: "P0001",
      hint: "too_many",
      message:
        "This change would work out 3 later entries again, too many for one save. Nothing was changed. Leave this entry as it is and add a correction with today's date",
    };
    await expect(
      rpc(f.db, "update_entry", f.org, {
        id: first.id,
        op_id: uid(),
        version: 1,
        ...buy("2020-06-01", 600),
      }),
    ).rejects.toMatchObject(refusal);
    await expect(
      rpc(f.db, "post_entry", f.org, { id: uid(), kind: "purchase", ...buy("2020-06-02") }),
    ).rejects.toMatchObject(refusal);
    await expect(rpc(f.db, "delete_entry", f.org, first.id, 1, uid())).rejects.toMatchObject({
      hint: "too_many",
    });
    expect(await lines(f.db)).toEqual(before);
    // Today's work goes on.
    await f.post("sale", {
      items: [{ item_id: f.item, qty: 1, unit_price: 900 }],
      money_account_id: f.byRole.cash,
    });
  });
  it("is 'busy', which the app tries again by itself, when the time went to waiting for another save", async () => {
    await time("1 second");
    await admin(
      f.db,
      `alter function private.check_size(jsonb, jsonb) rename to check_size_kept;
       create function private.check_size(a jsonb, b jsonb default null) returns void language sql as $$ select pg_sleep(1.1) $$`,
    );
    await expect(
      rpc(f.db, "post_entry", f.org, { id: uid(), kind: "purchase", ...buy("2020-06-02") }),
    ).rejects.toMatchObject({ code: "55P03", message: "The books are busy. Try again" });
    await admin(
      f.db,
      `drop function private.check_size(jsonb, jsonb); alter function private.check_size_kept(jsonb, jsonb) rename to check_size`,
    );
    await time("6 seconds");
    await rpc(f.db, "post_entry", f.org, { id: uid(), kind: "purchase", ...buy("2020-06-02") });
  });
});

describe("limits", () => {
  let f: Fixture;
  /** Saved before there were limits. */
  let large: { id: string }, many: { id: string };
  const SIZE = 65536;
  const details = (bytes: number) => {
    const bare = { amount: 100, money_account_id: f.byRole.cash, extra: "" };
    // As the database writes it: a space after each colon and comma. Two bytes per "é".
    const spaces = 5,
      free = bytes - JSON.stringify(bare).length - spaces;
    return { ...bare, extra: "é".repeat(Math.floor(free / 2)) + "x".repeat(free % 2) };
  };
  const rows = (n: number, unit_price = 1) => ({
    items: Array.from({ length: n }, () => ({ item_id: f.item, qty: 1, unit_price })),
    money_account_id: f.byRole.cash,
  });
  const change = (id: string, version: number, input: object) =>
    rpc(f.db, "update_entry", f.org, { id, op_id: uid(), version, date: DAY, input });
  const tooLarge = {
      code: "P0001",
      hint: "too_large",
      message: "This entry is too large to save. Split it into smaller entries",
    },
    tooMany = {
      code: "P0001",
      hint: "too_many_items",
      message: "One entry can have up to 200 items. Split it into two",
    };
  beforeAll(async () => {
    f = await fixture(BEFORE);
    await f.post("purchase", {
      items: [{ item_id: f.item, qty: 5000, unit_cost: 1 }],
      money_account_id: f.byRole.cash,
    });
    large = await f.post("owner_in", details(SIZE + 1000));
    many = await f.post("sale", rows(210));
    await f.db.exec("reset role");
    await f.db.exec(migration());
    await f.db.exec("set role authenticated");
  }, 60000);
  afterAll(async () => {
    await f?.db.close();
  });
  it("64 KB of details for a new entry, counted in bytes of the JSON text", async () => {
    expect(await one(f.db, `select octet_length('${JSON.stringify(details(SIZE))}'::jsonb::text) r`)).toBe(
      SIZE,
    );
    await f.post("owner_in", details(SIZE));
    await expect(f.post("owner_in", details(SIZE + 1))).rejects.toMatchObject(tooLarge);
  });
  it("64 KB when editing too, but a larger one from before can be changed, deleted and restored", async () => {
    const small = await f.post("owner_in", details(200));
    await expect(change(small.id, 1, details(SIZE + 1))).rejects.toMatchObject(tooLarge);
    await expect(change(large.id, 1, details(SIZE + 1001))).rejects.toMatchObject(tooLarge);
    await change(large.id, 1, { ...details(SIZE + 1000), amount: 999 });
    await change(large.id, 2, details(SIZE + 900));
    await rpc(f.db, "delete_entry", f.org, large.id, 3, uid());
    await rpc(f.db, "restore_entry", f.org, large.id, uid());
  });
  it("200 items for a new entry and for an edit, with the same room for what was saved before", async () => {
    const full = await f.post("sale", rows(200));
    await expect(f.post("sale", rows(201))).rejects.toMatchObject(tooMany);
    await expect(change(full.id, 1, rows(201))).rejects.toMatchObject(tooMany);
    await expect(change(many.id, 1, rows(211))).rejects.toMatchObject(tooMany);
    await change(many.id, 1, rows(210, 2));
    await change(many.id, 2, rows(205));
  }, 60000);
  it("5 businesses per owner. Being in someone else's does not count", async () => {
    const user = uid();
    await signIn(f.db, user);
    await admin(
      f.db,
      `insert into public.members (org_id, user_id, role) values ('${f.org}', '${user}', 'owner'); update public.members set active = false where user_id = '${user}'`,
    );
    for (let n = 0; n < 5; n++)
      await f.db.query("select public.create_organization($1, 'Owner')", [`Shop ${n}`]);
    await expect(f.db.query("select public.create_organization('Sixth', 'Owner')")).rejects.toMatchObject({
      code: "P0001",
      hint: "too_many_businesses",
      message: "You can have up to 5 businesses",
    });
    await signIn(f.db, f.userA);
  });
});

describe("the migration and its undo", () => {
  let f: Fixture,
    before: string[],
    saved: unknown,
    undone = false;
  beforeAll(async () => {
    f = await fixture(BEFORE);
    await f.post("purchase", {
      items: [{ item_id: f.item, qty: 100, unit_cost: 500 }],
      person_id: f.people.supplier,
    });
    for (let n = 0; n < 5; n++)
      await f.post("sale", {
        items: [{ item_id: f.item, qty: 1, unit_price: 900 }],
        person_id: f.people.customer,
      });
    before = await catalog(f.db);
    saved = await lines(f.db);
    await f.db.exec("reset role");
  });
  afterAll(async () => {
    await f?.db.close();
  });
  /** Two functions the undo file leaves for a save that was waiting while it ran. */
  const kept = /FUNCTION private\.(check_size|check_people)\([^)]*(jsonb|bigint)/;
  const nothing = async () => {
    await f.db.exec("rollback");
    const now = await catalog(f.db);
    expect(now.filter(x => !kept.test(x))).toEqual(before);
    expect(now.length - before.length).toBe(undone ? 2 : 0);
    expect(await lines(f.db)).toEqual(saved);
    await f.db.exec("reset role");
  };
  it("stops and undoes everything when a stored position differs from the sum of its lines", async () => {
    for (const [right, wrong] of [
      [
        "coalesce(sum(qty), 0), sum(debit::numeric - credit)",
        "coalesce(sum(qty), 0) + 1, sum(debit::numeric - credit)",
      ],
      [
        "coalesce(sum(qty), 0), sum(debit::numeric - credit)",
        "coalesce(sum(qty), 0), sum(debit::numeric - credit) + 1",
      ],
    ] as const) {
      expect(migration()).toContain(right);
      await expect(f.db.exec(migration().replace(right, wrong))).rejects.toThrow(
        /noted positions differ from the sum of their lines. Nothing was changed/,
      );
      await nothing();
    }
  });
  it("stops when a person's past is below zero, because saves no longer read it", async () => {
    await f.db.exec("begin");
    await f.db.query(
      `insert into public.entry_lines (org_id, entry_id, date, entry_no, account_id, person_id, debit, credit)
        select org_id, id, date, no, $1::uuid, $2::uuid, 0, 1000000 from public.entries where no = 2
        union all select org_id, id, date, no, $3::uuid, null, 1000000, 0 from public.entries where no = 2`,
      [f.byRole.receivable, f.people.customer, f.byRole.cash],
    );
    await f.db.exec("set constraints all immediate");
    await expect(f.db.exec(migration())).rejects.toThrow(/balance is below zero on \d+ earlier days/);
    await nothing();
  });
  it("stops when it is not run in one transaction", async () => {
    for (const file of [migration(), undo()]) {
      const second = file.indexOf("do $$", file.indexOf("do $$") + 1);
      await f.db.exec(file.slice(0, second));
      await expect(f.db.exec(file.slice(second))).rejects.toThrow("Run this file in one transaction");
      await nothing();
    }
  });
  it("changes no line, and the undo file puts the database back, more than once", async () => {
    for (let n = 0; n < 2; n++) {
      await f.db.exec(migration());
      expect(await one(f.db, "select count(*)::int r from private.positions")).toBe(3);
      expect(await lines(f.db)).toEqual(saved);
      expect(await catalog(f.db)).not.toEqual(before);
      await f.db.exec("reset role");
      await f.db.exec(undo());
      undone = true;
      await nothing();
      await f.db.exec("begin; set role authenticated");
      const sale = await f.post("sale", {
        items: [{ item_id: f.item, qty: 1, unit_price: 900 }],
        person_id: f.people.customer,
      });
      await rpc(f.db, "delete_entry", f.org, sale.id, 1, uid());
      await nothing();
    }
  });
});

it("a short run of the oracle: the same work before and after gives the same books", async () => {
  const shop = (db: PGlite): Db => ({
    query: async (sql, args) => ({ rows: (await db.query<Record<string, unknown>>(sql, args)).rows }),
    exec: sql => db.exec(sql),
  });
  let first: PGlite, second: PGlite;
  const r = await compare({
    seed: 2027,
    before: 30,
    after: 60,
    noteAfter: 2,
    first: async () => shop((first = await freshDb(BEFORE))),
    copy: async () => {
      // Otherwise the copy's numbers for new lines go on a little further.
      await first.exec("checkpoint");
      return shop((second = (await first.clone()) as PGlite));
    },
  });
  expect(r.saved).toBeGreaterThan(40);
  expect(r.noted).toBeGreaterThan(5);
  await first!.close();
  await second!.close();
}, 120000);

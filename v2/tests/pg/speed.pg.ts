// How long a busy shop waits, on a real server, and that the time grows with the number of entries and not with its
// square. The times are printed. SLOW=1 is for a server held back to part of one processor (see .github/workflows/v2.yml):
// there only the refusal counts, which must come from our own check before the server's limit of 8 seconds.
import { randomUUID as uid } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect, create, finish, template, type Shop } from "./server";
import { signedIn } from "./work";

const SLOW = !!process.env.SLOW,
  LIMIT = 8000; // statement_timeout for a signed-in person on the live server
let base: string;
beforeAll(async () => {
  base = await template();
});
afterAll(finish);

const seconds = (ms: number) => `${(ms / 1000).toFixed(2)} s`;
const median = (all: number[]) => [...all].sort((a, b) => a - b)[Math.floor(all.length / 2)]!;
const print = (line: string) => process.stdout.write(`SPEED ${SLOW ? "(slow core) " : ""}${line}\n`);
async function rpc(s: Shop, fn: string, ...args: unknown[]) {
  const r = await s.query(
    `select public.${fn}(${args.map((_, i) => `$${i + 1}`).join(",")}) r`,
    args.map(x => (x && typeof x === "object" ? JSON.stringify(x) : x)),
  );
  return r.rows[0]!.r;
}
/** A shop with one purchase and then `n` sales of `basket` items each, put in directly with the lines the server makes. */
async function shop(n: number, { basket = 1, credit = false, returns = false } = {}) {
  const s = await connect(await create(base));
  await signedIn(s, uid());
  const org = (await rpc(s, "create_organization", "Speed", "Owner")) as string,
    accounts = (await s.query("select id, code, role from public.accounts where org_id = $1", [org])).rows,
    role = (r: string) => accounts.find(a => a.role === r)!.id as string,
    income = accounts.find(a => a.code === 4010)!.id as string,
    items: string[] = [],
    person = uid(),
    purchase = uid();
  for (let i = 0; i < basket; i++) {
    items.push(uid());
    await rpc(s, "save_item", org, { id: items[i], name: `Item ${i}`, income_account_id: income });
  }
  await rpc(s, "save_person", org, { id: person, name: "Ali", kind: "customer" });
  const bought = (unit_cost: number) => ({
    date: "2020-01-01",
    memo: "",
    input: {
      money_account_id: role("cash"),
      items: items.map(item_id => ({ item_id, qty: basket > 50 ? 50000 : 1000000, unit_cost })),
    },
  });
  await rpc(s, "post_entry", org, { id: purchase, kind: "purchase", ...bought(1000) });
  const sold = {
    items: items.map(item_id => ({ item_id, qty: 1, unit_price: 1500 })),
    money_account_id: credit ? null : role("cash"),
    person_id: credit ? person : null,
  };
  await s.query(
    `insert into public.entries (id, org_id, no, date, kind, input, person_id, person_ids, item_ids, amount)
      select gen_random_uuid(), $1, 1 + g, date '2020-01-02' + (g * 1000 / $2::int),
          (case when $8 and g % 20 = 0 then 'sale_return' else 'sale' end)::public.entry_kind, $3, $4, $5, $6, $7
        from generate_series(1, $2::int) g`,
    [org, n, JSON.stringify(sold), sold.person_id, credit ? [person] : [], items, 1500 * basket, returns],
  );
  await s.query(
    `insert into public.entry_lines (org_id, entry_id, entry_no, date, account_id, person_id, item_id, qty, debit, credit)
      select e.org_id, e.id, e.no, e.date, x.account, x.person, x.item, case when e.kind = 'sale' then x.qty else -x.qty end,
          case when e.kind = 'sale' then x.dr else x.cr end, case when e.kind = 'sale' then x.cr else x.dr end
        from public.entries e cross join lateral (
          select v.* from unnest($2::uuid[]) i(id) cross join lateral (values
            ($3::uuid, null::uuid, null::uuid, null::numeric, 0::bigint, 1500::bigint),
            ($4::uuid, null, null, null, 1000, 0), ($5::uuid, null, i.id, -1, 0, 1000)) v(account, person, item, qty, dr, cr)
          union all select $6::uuid, $7::uuid, null, null, $8::bigint, 0) x
        where e.org_id = $1 and e.kind in ('sale', 'sale_return') order by e.date, e.no`,
    [
      org,
      items,
      income,
      role("cogs"),
      role("inventory"),
      role(credit ? "receivable" : "cash"),
      sold.person_id,
      1500 * basket,
    ],
  );
  await s.query("update private.counters set next_entry_no = $2 where org_id = $1", [org, n + 2]);
  // One in 40 entries is a return of a known sale.
  await s.query(
    `update public.entries e set input = e.input || jsonb_build_object('sale_id', (select b.id from public.entries b where b.org_id = e.org_id and b.no = e.no - 7))
      where kind = 'sale_return' and no % 40 = 1`,
  );
  await s.exec("vacuum analyze");
  await s.exec(`set statement_timeout = ${LIMIT}`);
  const timed = async (fn: string, p: object) => {
    const start = performance.now();
    const error = await rpc(s, fn, org, p).then(
      () => undefined,
      (e: { code: string; hint?: string; message: string }) => e,
    );
    return { ms: performance.now() - start, error };
  };
  let version = 0;
  return {
    s,
    /** The first purchase gets another cost, so everything after it is worked out again. */
    edit: (cost: number) =>
      timed("update_entry", { id: purchase, op_id: uid(), version: ++version, ...bought(cost) }),
    /** The middle one of 15 new sales today, after a few that make the first notes. */
    sale: async () => {
      const all: number[] = [];
      for (let i = 0; i < 20; i++) {
        const r = await timed("post_entry", {
          id: uid(),
          kind: "sale",
          date: "2023-06-01",
          memo: "",
          input: sold,
        });
        expect(r.error).toBeUndefined();
        if (i > 4) all.push(r.ms);
      }
      return median(all);
    },
  };
}

describe.skipIf(SLOW)("a busy shop", () => {
  it.each([
    ["one item", [1000, 2500, 5000], {}],
    ["five items", [500, 1000, 2000], { basket: 5 }],
    ["one in 20 a return", [1000, 2500, 5000], { returns: true }],
    ["one customer's credit", [1000, 2500, 5000], { credit: true }],
  ] as const)(
    "old cost changed, later sales of %s: the time grows with their number",
    async (name, sizes, kind) => {
      const each: number[] = [];
      for (const n of sizes) {
        const a = await shop(n, kind),
          all: number[] = [];
        for (const cost of [1010, 1020, 1030]) {
          const r = await a.edit(cost);
          expect(r.error).toBeUndefined();
          all.push(r.ms);
        }
        const ms = Math.min(...all);
        each.push(ms / n);
        print(`${name}: ${n} later entries ${seconds(ms)}; a new sale ${(await a.sale()).toFixed(1)} ms`);
        await a.s.close();
      }
      // The cost of one entry stays about the same. Before, it grew by more than three times over these sizes.
      expect(each.at(-1)! / each[0]!).toBeLessThan(1.7);
    },
  );
  it("a new sale after 10,000 of the same item takes as long as after 1,000", async () => {
    const few = await shop(1000),
      many = await shop(10000),
      [a, b] = [await few.sale(), await many.sale()];
    print(`a new sale: after 1,000 ${a.toFixed(1)} ms, after 10,000 ${b.toFixed(1)} ms`);
    expect(b).toBeLessThan(10);
    expect(b / a).toBeLessThan(2);
    await few.s.close();
    await many.s.close();
  });
  it("the largest input is refused before any costly work, and 200 items are saved quickly", async () => {
    const a = await shop(300, { basket: 200 }),
      full = await a.sale();
    print(`a sale of 200 items, each sold 300 times before: ${full.toFixed(0)} ms`);
    const org = (await a.s.query("select id from public.organizations")).rows[0]!.id as string;
    for (const megabytes of [1, 10]) {
      const start = performance.now();
      await expect(
        rpc(a.s, "post_entry", org, {
          id: uid(),
          kind: "sale",
          date: "2023-06-01",
          input: { note: "x".repeat(megabytes * 1e6) },
        }),
      ).rejects.toMatchObject({ hint: "too_large" });
      print(`${megabytes} MB of details refused after ${(performance.now() - start).toFixed(0)} ms`);
    }
    await a.s.close();
  });
});

describe("beyond the limit", () => {
  it.each([
    ["one item", SLOW ? 8000 : 40000, 1],
    ["five items", SLOW ? 2500 : 12000, 5],
    // Here one later entry alone takes long, so the check has the fewest chances.
    ["200 items", SLOW ? 100 : 400, 200],
  ])(
    "later sales of %s: our own refusal, well before the server's limit, and nothing is changed",
    async (name, n, basket) => {
      const a = await shop(n, { basket }),
        books = async () =>
          (
            await a.s.query(
              "select count(*) n, sum(hashtextextended(l::text, 0)) hash, (select sum(version) from public.entries) version from public.entry_lines l",
            )
          ).rows[0];
      await a.s.exec("set statement_timeout = 0");
      const before = await books();
      await a.s.exec(`set statement_timeout = ${LIMIT}`);
      const r = await a.edit(1010);
      print(`${name}, ${n} later entries: refused after ${seconds(r.ms)} of ${LIMIT / 1000}`);
      expect(r.error).toMatchObject({ code: "P0001", hint: "too_many" });
      expect(r.error!.message).toContain(`would work out ${n.toLocaleString("en")} later entries again`);
      expect(r.ms).toBeGreaterThan(5900);
      expect(r.ms).toBeLessThan(7500);
      await a.s.exec("set statement_timeout = 0");
      expect(await books()).toEqual(before);
      await a.s.close();
    },
  );
  it("a change that just fits is saved whole, with time to spare for its last checks", async () => {
    const small = await shop(300, { credit: true }),
      each = Math.min((await small.edit(1010)).ms, (await small.edit(1020)).ms) / 300,
      n = Math.round(5200 / each),
      a = await shop(n, { credit: true }),
      r = await a.edit(1010);
    print(
      `one customer's credit, ${n} later entries (${each.toFixed(2)} ms each): ${r.error ? "refused" : "saved"} after ${seconds(r.ms)}`,
    );
    // Near the line it can be our own refusal, but never the server's, which says nothing useful.
    if (r.error) expect(r.error).toMatchObject({ code: "P0001", hint: "too_many" });
    expect(r.ms).toBeLessThan(7500);
    await small.s.close();
    await a.s.close();
  });
});

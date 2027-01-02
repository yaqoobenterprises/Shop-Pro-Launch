// The migration on a shop that is open: saves wait for it and go on, and it gives up rather than hold the shop.
import { randomUUID as uid } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { connect, create, finish, template, type Shop } from "./server";
import { BEFORE, migration, signedIn, sound, undo } from "./work";

let base: string;
beforeAll(async () => {
  base = await template(BEFORE);
});
afterAll(finish);

/** One shop, used on two devices and by whoever runs the migration. */
async function open() {
  const name = await create(base),
    [first, second, admin] = (await Promise.all([1, 2, 3].map(() => connect(name)))) as [Shop, Shop, Shop],
    user = uid();
  for (const s of [first, second]) await signedIn(s, user);
  const org = (await first.query("select public.create_organization('Open shop', 'Owner') r")).rows[0]!
      .r as string,
    accounts = (await first.query("select id, code, role from public.accounts where org_id = $1", [org]))
      .rows,
    id = (by: (a: Record<string, unknown>) => boolean) => accounts.find(by)!.id as string,
    cash = id(a => a.role === "cash"),
    item = uid(),
    person = uid();
  const call = async (s: Shop, fn: string, p: object) =>
    (await s.query(`select public.${fn}($1, $2) r`, [org, JSON.stringify(p)])).rows[0]!.r as { no: number };
  await call(first, "save_item", { id: item, name: "Lamp", income_account_id: id(a => a.code === 4010) });
  await call(first, "save_person", { id: person, name: "Ali", kind: "customer" });
  const sell = (s: Shop) =>
    call(s, "post_entry", {
      id: uid(),
      kind: "sale",
      date: "2023-05-01",
      memo: "",
      input: { items: [{ item_id: item, qty: 1, unit_price: 900 }], person_id: person },
    });
  await call(first, "post_entry", {
    id: uid(),
    kind: "purchase",
    date: "2023-01-01",
    memo: "",
    input: { items: [{ item_id: item, qty: 100, unit_cost: 500 }], money_account_id: cash },
  });
  for (let n = 0; n < 60; n++) await sell(first);
  const waits = async (s: Shop) => {
    const pid = (s.client as unknown as { processID: number }).processID;
    for (let n = 0; n < 400; n++) {
      const r = await admin.query(
        "select wait_event_type = 'Lock' waits from pg_stat_activity where pid = $1",
        [pid],
      );
      if (r.rows[0]!.waits) return;
      await new Promise(done => setTimeout(done, 5));
    }
    throw new Error("It should have had to wait");
  };
  return {
    first,
    second,
    admin,
    sell,
    waits,
    close: () => Promise.all([first, second, admin].map(s => s.close())),
  };
}
const stock = async (s: Shop) =>
  Number((await s.query("select sum(qty) n from public.entry_lines")).rows[0]!.n);

it.each([
  ["the migration", migration, []],
  ["the undo file", undo, [migration]],
])("a save that comes in during %s waits, and is then saved right", async (_, file, already) => {
  const s = await open(),
    boss = await connect(s.admin.name);
  for (const sql of already) await boss.exec(sql());
  // Its functions are in use on this device already.
  await s.sell(s.second);
  await boss.exec("begin");
  const start = performance.now();
  await boss.exec(file());
  const saves = s.sell(s.second);
  await s.waits(s.second);
  // Reading goes on meanwhile. Only the undo file holds it too, for the moment it takes to remove things.
  if (file === migration) expect(await stock(s.first)).toBe(39);
  await boss.exec("commit");
  process.stdout.write(`MIGRATION held saves for ${(performance.now() - start).toFixed(0)} ms\n`);
  expect((await saves).no).toBe(63);
  expect(await stock(s.first)).toBe(38);
  for (const shop of [s.first, s.second]) await s.sell(shop);
  expect(await stock(s.first)).toBe(36);
  if (file === migration) await sound(s.admin);
  await boss.close();
  await s.close();
});

it("the migration waits for a save that has begun, and gives up after 5 seconds without changing anything", async () => {
  const s = await open(),
    boss = await connect(s.admin.name);
  await s.first.exec("begin");
  await s.sell(s.first);
  const failed = boss.exec(migration()).then(
    () => undefined,
    (e: Error) => e,
  );
  await s.waits(boss);
  expect(await failed).toMatchObject({ code: "55P03" });
  expect((await s.admin.query("select to_regclass('private.positions') r")).rows[0]!.r).toBeNull();
  const runs = boss.exec(migration());
  await s.waits(boss);
  await s.first.exec("commit");
  await runs;
  expect(await stock(s.second)).toBe(39);
  await s.sell(s.second);
  await sound(s.admin);
  await boss.close();
  await s.close();
});

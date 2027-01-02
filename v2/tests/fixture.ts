import { randomUUID } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { freshDb, signIn } from "./setup";

export const uid = () => randomUUID();
export const DAY = "2020-06-15";
export async function rpc<T = any>(db: PGlite, name: string, ...args: unknown[]): Promise<T> {
  const placeholders = args.map((_, i) => `$${i + 1}`).join(",");
  return (await db.query<{ result: T }>(`select public.${name}(${placeholders}) result`, args)).rows[0]!
    .result;
}
export async function report(db: PGlite, name: string, ...args: unknown[]) {
  return (
    await db.query<Record<string, any>>(
      `select * from public.${name}(${args.map((_, i) => `$${i + 1}`).join(",")})`,
      args,
    )
  ).rows;
}
/** Both tenants are created through real RPCs; no elevated fixture financial writes. */
export async function fixture(through?: string) {
  const db = await freshDb(through);
  const userA = uid(),
    userB = uid();
  await signIn(db, userB);
  const orgB = await rpc<string>(db, "create_organization", "Business B", "Owner B");
  const foreignAccounts = await report(db, "account_balances", orgB, DAY);
  const foreignCash = foreignAccounts.find(a => a.role === "cash")!.account_id;
  const foreignPerson = await rpc(db, "save_person", orgB, {
    id: uid(),
    name: "Other customer",
    kind: "customer",
  });
  const foreignItem = await rpc(db, "save_item", orgB, {
    id: uid(),
    name: "Other item",
    income_account_id: foreignAccounts.find(a => a.code === 4010)!.account_id,
  });
  await signIn(db, userA);
  const org = await rpc<string>(db, "create_organization", "Business A", "Owner A");
  const accounts = await report(db, "account_balances", org, DAY);
  const byCode = Object.fromEntries(accounts.map(a => [a.code, a.account_id])) as Record<number, string>;
  const byRole = Object.fromEntries(accounts.filter(a => a.role).map(a => [a.role, a.account_id])) as Record<
    string,
    string
  >;
  const people: Record<string, string> = {};
  for (const kind of ["customer", "supplier", "lender"]) {
    people[kind] = (await rpc(db, "save_person", org, { id: uid(), name: kind, kind })).id;
  }
  const item = (
    await rpc(db, "save_item", org, { id: uid(), name: "Widget", income_account_id: byCode[4010] })
  ).id as string;
  const post = (kind: string, input: unknown, date = DAY, extras: Record<string, unknown> = {}) =>
    rpc(db, "post_entry", org, { id: uid(), kind, date, input, ...extras });
  const get = async (id: string) =>
    (await db.query<any>("select * from public.entries where id = $1", [id])).rows[0];
  const edit = async (entry: { id: string }, changes: Record<string, unknown>) => {
    const current = await get(entry.id);
    return rpc(db, "update_entry", org, {
      id: current.id,
      op_id: uid(),
      version: current.edit_version ?? current.version,
      date: current.date,
      memo: current.memo,
      input: current.input,
      ...changes,
    });
  };
  const lines = async (id: string) =>
    (
      await db.query<any>(
        `select a.code, l.person_id, l.item_id, l.qty, l.debit, l.credit
    from public.entry_lines l join public.accounts a on a.id = l.account_id where l.entry_id = $1 order by a.code, l.id`,
        [id],
      )
    ).rows.map(l => [l.code, l.debit, l.credit, l.person_id, l.item_id, l.qty]);
  const balances = () => report(db, "account_balances", org, "2020-12-31");
  return {
    db,
    userA,
    userB,
    org,
    orgB,
    foreignCash,
    foreignPerson,
    foreignItem,
    byCode,
    byRole,
    people,
    item,
    post,
    get,
    edit,
    lines,
    balances,
  };
}
export type Fixture = Awaited<ReturnType<typeof fixture>>;

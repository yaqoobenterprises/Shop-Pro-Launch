import { execFileSync } from "node:child_process";
// @vitest-environment node
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { uuid_ossp } from "@electric-sql/pglite/contrib/uuid_ossp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BACKUP_TABLES, backupPrimaryKeys } from "../scripts/backup_format";

const migrations = new URL("../supabase/migrations/", import.meta.url);
const db = new PGlite({ extensions: { uuid_ossp } });
const owner = randomUUID(), cashier = randomUUID();
let shop: string, account: string;
const day = "2026-01-10";

async function identity(user: string, aal = "aal1") {
  await db.exec("SET ROLE authenticated");
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claim.aal', $2, false)", [user, aal]);
}
async function result<T>(sql: string, args: unknown[] = []): Promise<T> {
  return (await db.query<{ result: T }>(sql, args)).rows[0].result;
}
beforeAll(async () => {
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, raw_user_meta_data jsonb DEFAULT '{}'::jsonb);
    CREATE TABLE auth.mfa_factors (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, status text);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_user::text $$;
    CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
      SELECT jsonb_build_object('aal', current_setting('request.jwt.claim.aal', true))
    $$;
    GRANT USAGE ON SCHEMA auth TO authenticated;
  `);
  // Match production migration history. The legacy authorization proposal and
  // multi-chat migration are present in Git but are not applied on the linked project.
  for (const file of readdirSync(migrations).sort()) {
    if (!file.endsWith('.sql') || /^20261017062800|^20261117054753/.test(file)) continue;
    await db.exec(readFileSync(new URL(file, migrations), 'utf8'));
  }
  await db.query("INSERT INTO auth.users(id,email) VALUES ($1,'owner@example.test'),($2,'cashier@example.test')", [owner, cashier]);
  shop = await result("SELECT organization_id AS result FROM public.profiles WHERE id=$1", [owner]);
  account = await result("SELECT id AS result FROM public.payment_accounts WHERE organization_id=$1 AND is_default", [shop]);
  await db.query("INSERT INTO public.organization_members(organization_id,user_id,role) VALUES ($1,$2,'CASHIER')", [shop,cashier]);
  await db.query("UPDATE public.profiles SET organization_id=$1 WHERE id=$2", [shop,cashier]);
},60_000);
afterAll(async () => { await db.close(); });

describe("Cash Book release database contracts", () => {
  it("covers every migrated public table and its complete primary key in the archive manifest", async () => {
    const { rows } = await db.query<{ name: string; keys: string[] }>(`
      SELECT c.relname AS name, json_agg(a.attname ORDER BY k.ord) AS keys
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      JOIN pg_constraint p ON p.conrelid=c.oid AND p.contype='p'
      CROSS JOIN LATERAL unnest(p.conkey) WITH ORDINALITY k(attnum,ord)
      JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum=k.attnum
      WHERE n.nspname='public' AND c.relkind='r'
      GROUP BY c.relname ORDER BY c.relname
    `);
    expect(BACKUP_TABLES.map(table => ({ name: table.name, keys: backupPrimaryKeys(table) }))
      .sort((a,b) => a.name.localeCompare(b.name))).toEqual(rows);
  });
  it("checks generated TypeScript signatures against the migrated catalog", async () => {
    const sql = readFileSync(new URL("../scripts/cashbook_rpc_catalog.sql", import.meta.url),"utf8");
    const { rows } = await db.query<{ jsonb_agg: string }>(sql);
    const args = ["scripts/generate_cashbook_rpc_types.mjs"];
    if (process.env.SHOP_PRO_GENERATE_RPC !== "1") args.push("--check");
    execFileSync(process.execPath,args,{ input: Object.values(rows[0])[0] });
  });

  it("derives authorization from active membership and verified assurance", async () => {
    await identity(cashier);
    expect(await result("SELECT to_jsonb(w) AS result FROM public.cashbook_workspace() w")).toEqual({
      organization_id: shop, organization_role: "CASHIER",
    });
    await db.exec("RESET ROLE");
    await db.query("INSERT INTO auth.mfa_factors(user_id,status) VALUES($1,'verified')",[cashier]);
    await identity(cashier);
    expect(await result("SELECT count(*)::int AS result FROM public.cashbook_workspace()")).toBe(0);
    await identity(cashier,"aal2");
    expect(await result("SELECT count(*)::int AS result FROM public.cashbook_workspace()")).toBe(1);
    await expect(result("SELECT public.ledgermate_available() AS result")).rejects.toMatchObject({ code: "42501" });
    await db.exec("RESET ROLE");
    await db.query("UPDATE public.organization_members SET is_active=false WHERE user_id=$1 AND organization_id=$2",[cashier,shop]);
    await identity(cashier,"aal2");
    expect(await result("SELECT count(*)::int AS result FROM public.cashbook_workspace()")).toBe(0);
  });

  it("resumes an interrupted 101-row register without duplicate movements or mixed revisions", async () => {
    await identity(owner);
    const input = [
      ...Array.from({ length: 100 }, (_, index) => ({ date: day, type: "income", amountPaisa: 125, description: "Synthetic receipt " + index })),
      { date: day, type: "expense", amountPaisa: 501, description: "Synthetic expense" },
    ];
    const prepare = (rows: unknown[]) => result<{ id: string; posted: number }>(
      "SELECT public.prepare_paper_register($1,$2) AS result", [account, JSON.stringify(rows)]);
    const commit = (id: string, count: number) => result<{ posted: number }>(
      "SELECT public.commit_paper_register($1,$2) AS result", [id,count]);
    const filters = JSON.stringify({ startDate: day, endDate: day });
    const readPage = (revision: string | null, cursor: unknown) => result<{
      revision: string; records: { id: string; amount_paisa: number }[]; next: unknown;
    }>("SELECT public.cashbook_read_page($1,$2,$3,100) AS result",[filters,revision,cursor && JSON.stringify(cursor)]);
    await expect(prepare([{ ...input[0], amountPaisa: 0 }])).rejects.toMatchObject({ code: "22023" });
    const batch = await prepare(input);
    expect((await commit(batch.id,0)).posted).toBe(100);
    expect((await commit(batch.id,0)).posted).toBe(100);
    const initial = await readPage(null,null);
    expect(await prepare(input)).toMatchObject({ id: batch.id, posted: 100 });
    expect((await commit(batch.id,100)).posted).toBe(101);
    await expect(readPage(initial.revision,null)).rejects.toMatchObject({ code: "PT409" });
    expect(await prepare(input)).toMatchObject({ id: batch.id, posted: 101 });

    const report = await result<{ revision: string }>("SELECT public.cashbook_read_report($1,'day') AS result",[filters]);
    expect(report).toMatchObject({ organizationId: shop, report: { totals: {
      income_paisa: 12500, expense_paisa: 501, net_profit_paisa: 11999, transaction_count: 101,
    } } });
    const first = await readPage(report.revision,null);
    const next = await readPage(report.revision,first.next);
    expect(new Set([...first.records,...next.records].map(row => row.id)).size).toBe(101);
    expect(next.records).toHaveLength(1);
    expect(next.next).toBeNull();
    const statement = await result<{ records: unknown[]; next: unknown }>(
      "SELECT public.cashbook_account_statement($1,$2,NULL,100) AS result",[account,report.revision]);
    expect(statement).toMatchObject({ organizationId: shop, balancePaisa: 11999, movementTotal: "11999" });
    expect(statement.records).toHaveLength(100);
    const older = await result<{ records: unknown[]; next: unknown }>(
      "SELECT public.cashbook_account_statement($1,$2,$3,100) AS result",[account,report.revision,JSON.stringify(statement.next)]);
    expect(older.records).toHaveLength(1);
    expect(older.next).toBeNull();
  });

  it("replays a transfer once with exactly two signed legs and unchanged operating reports", async () => {
    await identity(owner);
    const bank = await result<string>("INSERT INTO public.payment_accounts(organization_id,name,type,opening_balance) VALUES($1,'Synthetic bank','BANK',0) RETURNING id AS result", [shop]);
    const filters = JSON.stringify({ startDate: day, endDate: day });
    const before = await result<{ report: { totals: unknown } }>("SELECT public.cashbook_read_report($1) AS result", [filters]);
    const transfer = randomUUID();
    const post = () => db.query(`INSERT INTO public.account_transfers(id,idempotency_key,organization_id,from_account_id,to_account_id,amount,date,created_by)
      VALUES($1::uuid,$1::text,$2,$3,$4,12.05,$5,$6) ON CONFLICT(id) DO NOTHING`, [transfer,shop,account,bank,day,owner]);
    await post();
    await post(); // Same durable ID after a lost acknowledgement.
    const legs = await db.query<{ account_id: string; amount_paisa: number }>(
      "SELECT account_id,amount_paisa FROM public.account_ledger_entries WHERE transfer_id=$1 ORDER BY amount_paisa", [transfer]);
    expect(legs.rows).toEqual([{ account_id: account, amount_paisa: -1205 }, { account_id: bank, amount_paisa: 1205 }]);
    expect(await result("SELECT sum(balance_paisa)::text AS result FROM public.payment_accounts WHERE organization_id=$1", [shop])).toBe('11999');
    expect(await result("SELECT count(*)::int AS result FROM public.payment_accounts a WHERE a.organization_id=$1 AND a.balance_paisa<>(SELECT coalesce(sum(e.amount_paisa),0) FROM public.account_ledger_entries e WHERE e.account_id=a.id)", [shop])).toBe(0);
    const after = await result<{ report: { totals: unknown } }>("SELECT public.cashbook_read_report($1) AS result", [filters]);
    expect(after.report.totals).toEqual(before.report.totals);
  });

  it("limits LedgerMate inference and supplies server-verified totals", async () => {
    await identity(owner);
    const query = JSON.stringify([{ startDate: day, endDate: day }]);
    const begin = () => result<{ requestId: string }>("SELECT public.begin_ledgermate_request($1,true) AS result",[query]);
    const finish = (id: string) => db.query("SELECT public.finish_ledgermate_request($1)",[id]);
    const first = await begin();
    expect(first).toMatchObject({ context: { periods: [{ totals: { net_profit_paisa: "11999" } }],
      balances: { active_balance_paisa: "11999" } } });
    await expect(begin()).rejects.toMatchObject({ code: "PT429" });
    await finish(first.requestId);
    for (let index = 1; index < 10; index++) await finish((await begin()).requestId);
    await expect(begin()).rejects.toMatchObject({ code: "PT429" });
  });
});

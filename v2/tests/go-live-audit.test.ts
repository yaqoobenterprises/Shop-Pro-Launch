import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { fixture, type Fixture } from "./fixture";
// @ts-expect-error Shared recovery scripts are plain Node modules.
import { invariantCounts, readAuditSql } from "../../scripts/recovery/audit.mjs";

const audit = readFileSync("scripts/audit_v2_readonly.sql", "utf8");
type Counts = Record<string, number> & { row_counts: Record<string, number> };
const adapter = (db: PGlite) => ({ query: async (sql: string) => db.exec(sql) });
async function counts(db: PGlite) {
  const results = await db.exec(audit);
  return results.find(result => result.rows[0] && "audit_counts" in (result.rows[0] as object))!.rows[0] as {
    audit_counts: Counts;
  };
}
let f: Fixture, corrupt: PGlite;
beforeAll(async () => {
  f = await fixture();
  // Independent damaged-schema fixture: never weaken the real balanced trigger.
  corrupt = new PGlite();
  await corrupt.exec(`create schema private;
    create table public.entries (id int, org_id int);
    create table public.entry_lines (entry_id int, org_id int, debit bigint, credit bigint);
    create table public.closings (entry_id int, org_id int);`);
  for (const name of [
    "organizations",
    "members",
    "profiles",
    "accounts",
    "people",
    "items",
    "bills",
    "sync_changes",
    "entry_history",
  ])
    await corrupt.exec(`create table public.${name} (id int)`);
  for (const name of ["counters", "requests", "profile_requests"])
    await corrupt.exec(`create table private.${name} (id int)`);
  for (const { name } of (
    await corrupt.query<{ name: string }>(`select tablename as name from pg_tables where schemaname='public'`)
  ).rows)
    await corrupt.exec(`alter table public.${name} enable row level security`);
});
afterAll(async () => {
  await f?.db.close();
  await corrupt?.close();
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await corrupt.exec(
    "rollback; delete from public.entry_lines; delete from public.entries; delete from public.closings;",
  );
});

it("audits real migrated/posting tables, exact row counts, and stays read-only", async () => {
  await f.post("owner_in", { amount: 10000, money_account_id: f.byRole.cash });
  await f.db.exec("reset role");
  const { audit_counts: result } = await counts(f.db);
  expect(result.row_counts["public.entries"]).toBe(1);
  expect(result.row_counts["public.entry_lines"]).toBe(2);
  const tables = await f.db.query<{ name: string }>(
    `select schemaname||'.'||tablename as name from pg_tables where schemaname in ('public','private')`,
  );
  expect(Object.keys(result.row_counts).sort()).toEqual(tables.rows.map(row => row.name).sort());
  await f.db.exec("begin isolation level repeatable read read only");
  await expect(invariantCounts(adapter(f.db), audit)).resolves.toEqual({
    unbalanced_entries: 0,
    unequal_total_debits_credits: 0,
    orphan_lines: 0,
    cross_org_entry_rows: 0,
    public_tables_without_rls: 0,
    wrong_noted_positions: 0,
  });
  expect((await f.db.query(`show transaction_read_only`)).rows[0]).toEqual({ transaction_read_only: "on" });
  await expect(f.db.exec(`insert into public.profiles(user_id) values(gen_random_uuid())`)).rejects.toThrow(
    /read.only/i,
  );
  await f.db.exec("rollback");
  expect(audit.trim()).toMatch(/^--[\s\S]*BEGIN READ ONLY;[\s\S]*ROLLBACK;$/);
});

it("passes an empty book without treating positive row inventory as violations", async () => {
  expect((await counts(corrupt)).audit_counts.row_counts["public.entries"]).toBe(0);
  await expect(invariantCounts(adapter(corrupt), audit)).resolves.toMatchObject({ unbalanced_entries: 0 });
});
it("rejects an unbalanced entry before a recovery point can be verified", async () => {
  await corrupt.exec(
    "insert into public.entries values(1,1); insert into public.entry_lines values(1,1,101,0)",
  );
  expect((await counts(corrupt)).audit_counts).toMatchObject({
    unbalanced_entries: 1,
    unequal_total_debits_credits: 1,
  });
  await expect(invariantCounts(adapter(corrupt), audit)).rejects.toThrow(/invariant failed/);
});
it("rejects two individually unbalanced entries even when global totals cancel", async () => {
  await corrupt.exec(
    "insert into public.entries values(1,1),(2,1); insert into public.entry_lines values(1,1,101,0),(2,1,0,101)",
  );
  expect((await counts(corrupt)).audit_counts).toMatchObject({
    unbalanced_entries: 2,
    unequal_total_debits_credits: 0,
  });
  await expect(invariantCounts(adapter(corrupt), audit)).rejects.toThrow();
});
it("rejects orphan lines", async () => {
  await corrupt.exec("insert into public.entry_lines values(99,1,101,0),(99,1,0,101)");
  expect((await counts(corrupt)).audit_counts.orphan_lines).toBe(2);
  await expect(invariantCounts(adapter(corrupt), audit)).rejects.toThrow();
});
it.each(["entry_lines", "closings"])("rejects cross-org %s rows", async table => {
  await corrupt.exec("insert into public.entries values(1,1)");
  await corrupt.exec(
    table === "closings"
      ? "insert into public.closings values(1,2)"
      : "insert into public.entry_lines values(1,2,101,0),(1,2,0,101)",
  );
  expect((await counts(corrupt)).audit_counts.cross_org_entry_rows).toBe(table === "closings" ? 1 : 2);
  await expect(invariantCounts(adapter(corrupt), audit)).rejects.toThrow();
});
it("rejects a public table with RLS disabled", async () => {
  await corrupt.exec("alter table public.entries disable row level security");
  try {
    await expect(invariantCounts(adapter(corrupt), audit)).rejects.toThrow();
  } finally {
    await corrupt.exec("alter table public.entries enable row level security");
  }
});
it("defaults to v1, selects v2 explicitly and fails a missing audit instead of falling back", async () => {
  vi.stubEnv("SHOP_PRO_AUDIT_SQL", "");
  expect(await readAuditSql()).toBe(readFileSync("../scripts/audit_cashbook_readonly.sql", "utf8"));
  vi.stubEnv("SHOP_PRO_AUDIT_SQL", resolve("scripts/audit_v2_readonly.sql"));
  expect(await readAuditSql()).toBe(audit);
  vi.stubEnv("SHOP_PRO_AUDIT_SQL", resolve("missing-audit.sql"));
  await expect(readAuditSql()).rejects.toThrow();
});
it.each([
  null,
  [],
  {},
  { entries: -1 },
  { entries: "1" },
  { entries: 0.5 },
  { entries: Number.MAX_SAFE_INTEGER + 1 },
])("rejects malformed row inventory %j", async row_counts => {
  const client = { query: async () => ({ rows: [{ audit_counts: { unbalanced_entries: 0, row_counts } }] }) };
  await expect(invariantCounts(client, "select audit")).rejects.toThrow();
});

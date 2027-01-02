// Made-up shops on a real PostgreSQL server, never the live one. PG_URL names a server of this machine where new
// databases may be made, for example postgresql://postgres@127.0.0.1:5432/postgres. They are not removed again (the
// oracle makes about 4 GB), so use a server made for this, as CI does.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import type { Db } from "./work";

export const PG_URL = process.env.PG_URL ?? "postgresql://postgres:postgres@127.0.0.1:5432/postgres";
if (!["127.0.0.1", "localhost"].includes(new URL(PG_URL).hostname))
  throw new Error("These tests make databases: use a server on this machine");
// Counts and whole paisa as numbers, as in the other tests.
pg.types.setTypeParser(20, Number);

export type Shop = Db & { client: pg.Client; name: string; close: () => Promise<void> };
export async function connect(name: string): Promise<Shop> {
  const url = new URL(PG_URL);
  if (name) url.pathname = `/${name}`;
  const client = new pg.Client({ connectionString: url.href });
  await client.connect();
  // A test that waits for ever should fail instead.
  await client.query("set statement_timeout = '60s'");
  return {
    client,
    name,
    query: (sql, args) => client.query(sql, args),
    exec: sql => client.query(sql),
    close: () => client.end(),
  };
}
const run = `books_${process.pid}_${Date.now().toString(36)}`;
let made = 0,
  admin: Promise<Shop> | undefined,
  turn: Promise<unknown> = Promise.resolve();
/** A new database, empty or a copy of one that nobody is connected to. */
export async function create(from = "template0"): Promise<string> {
  const name = `${run}_${++made}`;
  const main = await (admin ??= connect(""));
  // One at a time: the server refuses to copy a database that is being copied.
  const next = turn.then(() => main.exec(`create database ${name} template ${from}`));
  turn = next.catch(() => {});
  await next;
  return name;
}
/** Ends the connection that makes the databases. */
export const finish = async () => (await admin)?.close();
/** A database with the stand-ins for Supabase and every migration up to `through`, closed, ready to be copied. */
export async function template(through?: string): Promise<string> {
  const name = await create(),
    db = await connect(name);
  await db.exec(`do $$ declare r text; begin
      foreach r in array array['anon', 'authenticated', 'service_role'] loop
        if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I', r); end if;
      end loop; end $$;
    create schema auth; grant usage on schema auth to authenticated, anon;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) $$;
    create table auth.mfa_factors (user_id uuid not null, status text not null);
    grant select on auth.mfa_factors to authenticated;`);
  const dir = join(import.meta.dirname, "..", "..", "supabase", "migrations");
  for (const f of readdirSync(dir)
    .filter(f => f.endsWith(".sql") && (!through || f <= through))
    .sort())
    await db.exec(readFileSync(join(dir, f), "utf8"));
  await db.close();
  return name;
}

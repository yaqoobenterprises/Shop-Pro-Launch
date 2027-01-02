import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

/** Fresh database with Supabase auth stubs and every v2 migration applied. */
export async function freshDb(through?: string) {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; grant usage on schema auth to authenticated, anon;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) $$;
    create table auth.mfa_factors (user_id uuid not null, status text not null);
    grant select on auth.mfa_factors to authenticated;
  `);
  const dir = join(import.meta.dirname, "..", "supabase", "migrations");
  for (const f of readdirSync(dir)
    .filter(f => f.endsWith(".sql") && (!through || f <= through))
    .sort()) {
    await db.exec(readFileSync(join(dir, f), "utf8"));
  }
  return db;
}

/** Act as a signed-in user (aal1 or aal2) for the following queries. */
export async function signIn(db: PGlite, userId: string, aal: "aal1" | "aal2" = "aal1") {
  await db.exec(`reset role;`);
  await db.query(
    `select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', $2, false)`,
    [userId, JSON.stringify({ sub: userId, aal })],
  );
  await db.exec(`set role authenticated;`);
}

import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';

export const ACCOUNTING_OWNER = '11111111-1111-1111-1111-111111111111';
export const ACCOUNTING_OTHER = '22222222-2222-2222-2222-222222222222';
export const ACCOUNTING_SESSION = '33333333-3333-3333-3333-333333333333';
export const accountingChart = [
  { id: 'assets', code: '1000', name: 'Assets', type: 'asset', posting: false, active: true, cash: false },
  { id: 'cash', code: '1100', name: 'Cash', type: 'asset', parentId: 'assets', posting: true, active: true, cash: true },
  { id: 'receivable', code: '1200', name: 'Accounts receivable', type: 'asset', parentId: 'assets', control: 'receivable', posting: true, active: true, cash: false },
  { id: 'payable', code: '2100', name: 'Accounts payable', type: 'liability', control: 'payable', posting: true, active: true, cash: false },
  { id: 'capital', code: '3100', name: 'Owner capital', type: 'equity', posting: true, active: true, cash: false },
  { id: 'income', code: '4100', name: 'Service income', type: 'income', posting: true, active: true, cash: false },
  { id: 'expense', code: '5100', name: 'Operating expense', type: 'expense', posting: true, active: true, cash: false },
];
export function cashJournal(id = 'journal-1', amount = 10000, date = '2026-12-01') {
  return { id, date, reference: id, memo: 'Synthetic test transaction', status: 'posted', createdAt: `${date}T10:00:00Z`, lines: [
    { id: `${id}-cash`, accountId: 'cash', debit: amount, credit: 0 },
    { id: `${id}-income`, accountId: 'income', debit: 0, credit: amount },
  ] };
}
export async function accountingDatabase(options: { withDeferredPrivilegeFix?: boolean } = {}) {
  const db = await PGlite.create();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY,is_anonymous boolean DEFAULT false);
    CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid REFERENCES auth.users(id),not_after timestamptz);
    CREATE TABLE auth.mfa_factors(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid,status text);
    CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT COALESCE(NULLIF(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT (auth.jwt()->>'sub')::uuid $$;
    GRANT USAGE ON SCHEMA auth TO authenticated,anon;
    GRANT EXECUTE ON FUNCTION auth.uid(),auth.jwt() TO authenticated,anon;
    INSERT INTO auth.users(id) VALUES ('${ACCOUNTING_OWNER}'),('${ACCOUNTING_OTHER}');
    INSERT INTO auth.sessions(id,user_id) VALUES ('${ACCOUNTING_SESSION}','${ACCOUNTING_OWNER}'),('44444444-4444-4444-4444-444444444444','${ACCOUNTING_OTHER}');
  `);
  const directory = new URL('../../supabase/migrations/', import.meta.url);
  for (const name of readdirSync(directory).filter(name => /_accounting_(foundation|api)\.sql$/.test(name) || (options.withDeferredPrivilegeFix !== false && name.endsWith('_accounting_deferred_validation_privileges.sql'))).sort()) {
    await db.exec(readFileSync(new URL(name, directory), 'utf8'));
  }
  async function identity(user = ACCOUNTING_OWNER, aal = 'aal2', session = user === ACCOUNTING_OWNER ? ACCOUNTING_SESSION : '44444444-4444-4444-4444-444444444444') {
    await db.exec('RESET ROLE');
    await db.query("SELECT set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub: user, session_id: session, aal })]);
    await db.exec('SET ROLE authenticated');
  }
  async function rpc<T = any>(name: string, args: unknown[]) {
    return (await db.query<{ result: T }>(`SELECT public.${name}(${args.map((_, i) => `$${i + 1}`).join(',')}) AS result`, args)).rows[0].result;
  }
  async function admin(sql: string, args: unknown[] = []) {
    await db.exec('RESET ROLE');
    try { return (await db.query<any>(sql, args)).rows; } finally { await db.exec('SET ROLE authenticated'); }
  }
  await identity();
  const meta = await rpc('accounting_bootstrap', ['Test business', 'PKR', 7, JSON.stringify(accountingChart)]);
  let revision = meta.revision;
  async function write(action: string, data: unknown, operation = crypto.randomUUID(), expected = revision, book = meta.bookId) {
    const result = await rpc('accounting_write', [book, operation, expected, action, JSON.stringify(data)]);
    revision = result.revision;
    return result;
  }
  return { db, identity, rpc, admin, bookId: meta.bookId, write, read: () => rpc('accounting_read', [meta.bookId]), close: () => db.close() };
}

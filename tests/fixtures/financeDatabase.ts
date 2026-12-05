import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';

export const FINANCE_SHOP = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
export const OTHER_SHOP = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
export const OWNER = '11111111-1111-1111-1111-111111111111';
export const CASHIER = '22222222-2222-2222-2222-222222222222';
export const OUTSIDER = '33333333-3333-3333-3333-333333333333';
const SESSION = '44444444-4444-4444-4444-444444444444';
export const DAY = '2026-12-04';

export async function financeDatabase(cutover = '2026-12-01') {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth; CREATE SCHEMA private;
    CREATE TABLE auth.users(id UUID PRIMARY KEY,email_confirmed_at TIMESTAMPTZ DEFAULT now(),deleted_at TIMESTAMPTZ,banned_until TIMESTAMPTZ,email TEXT);
    CREATE TABLE auth.sessions(id UUID,user_id UUID,not_after TIMESTAMPTZ);
    CREATE FUNCTION auth.jwt() RETURNS JSONB LANGUAGE sql STABLE AS $$ SELECT COALESCE(NULLIF(current_setting('request.jwt.claims',true),''),'{}')::JSONB; $$;
    CREATE FUNCTION auth.uid() RETURNS UUID LANGUAGE sql STABLE AS $$ SELECT NULLIF(auth.jwt()->>'sub','')::UUID; $$;
    CREATE TABLE public.organizations(id UUID PRIMARY KEY,name TEXT,timezone TEXT);
    CREATE TABLE public.organization_members(organization_id UUID,user_id UUID,role TEXT,is_active BOOLEAN,UNIQUE(organization_id,user_id));
    CREATE TABLE public.profiles(id UUID PRIMARY KEY,organization_id UUID,full_name TEXT,email TEXT,role TEXT,is_active BOOLEAN);
    CREATE TABLE public.shop_members(user_id UUID PRIMARY KEY,organization_id UUID);
    CREATE TABLE public.transactions(id UUID PRIMARY KEY DEFAULT gen_random_uuid(),organization_id UUID,type TEXT,status TEXT DEFAULT 'active',business_date DATE,amount_paisa BIGINT);
    CREATE FUNCTION private.get_org_role(shop UUID) RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
      SELECT role FROM public.organization_members WHERE organization_id=shop AND user_id=auth.uid() AND is_active; $$;
    CREATE FUNCTION private.current_user_meets_mfa_requirement() RETURNS BOOLEAN LANGUAGE sql STABLE AS $$
      SELECT COALESCE(auth.jwt()->>'mfa_required','false')<>'true' OR auth.jwt()->>'aal'='aal2'; $$;
    GRANT USAGE ON SCHEMA auth,private TO authenticated;
    INSERT INTO public.organizations VALUES('${FINANCE_SHOP}','Yaqoob Enterprises','Asia/Karachi'),('${OTHER_SHOP}','Other shop','Asia/Karachi');
    INSERT INTO auth.users(id) VALUES('${OWNER}'),('${CASHIER}'),('${OUTSIDER}');
    INSERT INTO auth.sessions VALUES('${SESSION}','${OWNER}',NULL),('${SESSION}','${CASHIER}',NULL),('${SESSION}','${OUTSIDER}',NULL);
    INSERT INTO public.organization_members VALUES('${FINANCE_SHOP}','${OWNER}','OWNER',true),('${FINANCE_SHOP}','${CASHIER}','CASHIER',true),('${OTHER_SHOP}','${OUTSIDER}','OWNER',true);
    INSERT INTO public.profiles(id,organization_id) VALUES('${OWNER}','${FINANCE_SHOP}'),('${CASHIER}','${FINANCE_SHOP}'),('${OUTSIDER}','${OTHER_SHOP}');
  `);
  const directory = new URL('../../supabase/migrations/', import.meta.url);
  for (const file of readdirSync(directory).filter(name => name.startsWith('20261205') && name.includes('_finance_')).sort()) {
    try { await db.exec(readFileSync(new URL(file, directory), 'utf8')); }
    catch (error) { await db.close(); throw new Error(`Migration ${file}: ${String(error)}`, { cause: error }); }
  }
  async function identity(user = OWNER, aal = 'aal2', extra = {}) {
    await db.exec('RESET ROLE');
    await db.query("SELECT set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub: user, session_id: SESSION, aal, ...extra })]);
    await db.exec('SET ROLE authenticated');
  }
  await identity();
  async function rpc<T = any>(name: string, args: unknown[]): Promise<T> {
    const placeholders = args.map((_, index) => `$${index + 1}`).join(',');
    const result = await db.query<{ result: T }>(`SELECT public.${name}(${placeholders}) result`, args);
    return result.rows[0].result;
  }
  async function admin<T = any>(sql: string, args: unknown[] = []) {
    await db.exec('RESET ROLE');
    try { return (await db.query<T>(sql, args)).rows; }
    finally { await db.exec('SET ROLE authenticated'); }
  }
  async function account(code: string) {
    return (await admin<{ id: string }>('SELECT id FROM public.finance_accounts WHERE organization_id=$1 AND code=$2', [FINANCE_SHOP, code]))[0].id;
  }
  async function record(kind: string, data: unknown) {
    return rpc('finance_save_record', [FINANCE_SHOP, kind, null, null, JSON.stringify(data)]);
  }
  async function trade(kind: string, payload: Record<string, unknown>, operation = crypto.randomUUID()) {
    return rpc('finance_post_trade', [FINANCE_SHOP, operation, kind, JSON.stringify({ businessDate: DAY, ...payload })]);
  }
  async function control(kind: string, payload: Record<string, unknown>, operation = crypto.randomUUID()) {
    return rpc('finance_post_control', [FINANCE_SHOP, operation, kind, JSON.stringify({ businessDate: DAY, ...payload })]);
  }
  async function payment(kind: string, payload: Record<string, unknown>, operation = crypto.randomUUID()) {
    return rpc('finance_post_payment', [FINANCE_SHOP, operation, kind, JSON.stringify({ businessDate: DAY, ...payload })]);
  }
  await rpc('finance_initialize', [FINANCE_SHOP, cutover, 7]);
  async function activate() {
    await control('OPENING', { businessDate: cutover, verified: true, legacyReviewed: true, journal: [
      { accountId: await account('1000'), amountMinor: '100000' },
      { accountId: await account('3000'), amountMinor: '-100000' },
    ] });
  }
  return { db, identity, rpc, admin, account, record, trade, control, payment, activate, close: () => db.close() };
}

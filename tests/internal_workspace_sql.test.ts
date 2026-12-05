// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';

describe('internal workspace migration against actual SQL privileges and functions', () => {
  const db = new PGlite();
  const actor = '11111111-1111-1111-1111-111111111111';
  const shop = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  beforeAll(async () => {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE SCHEMA auth; CREATE SCHEMA private;
      CREATE FUNCTION auth.uid() RETURNS UUID LANGUAGE sql STABLE AS $$ SELECT '${actor}'::uuid; $$;
      CREATE FUNCTION private.current_user_meets_mfa_requirement() RETURNS boolean LANGUAGE sql AS $$ SELECT true; $$;
      CREATE FUNCTION public.get_auth_org_id() RETURNS UUID LANGUAGE sql AS $$ SELECT '${shop}'::uuid; $$;
      CREATE TABLE auth.users(id uuid PRIMARY KEY);
      CREATE TABLE public.profiles(id uuid PRIMARY KEY,organization_id uuid,full_name text,email text,role text,avatar_url text);
      CREATE TABLE public.organization_members(user_id uuid,organization_id uuid,role text,is_active boolean,UNIQUE(user_id,organization_id));
      CREATE TABLE public.organizations(id uuid PRIMARY KEY,timezone text);
      CREATE TABLE public.shop_members(user_id uuid PRIMARY KEY,organization_id uuid,full_name text,email text,role text);
      CREATE TABLE public.payment_accounts(id uuid,organization_id uuid,name text,type text,opening_balance numeric,balance_paisa bigint,current_balance numeric,is_active boolean,is_default boolean);
      CREATE TABLE public.transactions(id uuid,organization_id uuid,account_id uuid,type text,adjustment_dir text,business_date date,idempotency_key text,created_by uuid,created_at timestamptz,device_entry_time timestamptz,raw_text text,amount_paisa bigint);
      CREATE TABLE public.account_transfers(id uuid,organization_id uuid,from_account_id uuid,to_account_id uuid,amount numeric,date date,created_by text,account_posted boolean,status text,void_reason text,voided_at timestamptz,voided_by uuid);
      ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
      CREATE POLICY "Members can update transactions" ON public.transactions FOR UPDATE TO authenticated USING(true) WITH CHECK(true);
      CREATE FUNCTION private.get_org_role(target uuid) RETURNS text LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
        SELECT role FROM public.organization_members WHERE user_id=auth.uid() AND organization_id=target AND is_active; $$;
      GRANT USAGE ON SCHEMA auth,private TO authenticated;
      GRANT SELECT,INSERT,UPDATE ON public.payment_accounts,public.profiles,public.shop_members TO authenticated;
      INSERT INTO auth.users VALUES('${actor}');
      INSERT INTO public.organizations VALUES('${shop}','Asia/Karachi');
      INSERT INTO public.profiles VALUES('${actor}','${shop}','Owner','owner@example.invalid','OWNER',NULL);
      INSERT INTO public.organization_members VALUES('${actor}','${shop}','CASHIER',true);
    `);
    await db.exec(readFileSync(new URL('../supabase/migrations/20261205073523_secure_internal_workspace.sql', import.meta.url), 'utf8'));
  });
  afterAll(() => db.close());

  it('removes effective money and identity-field writes while preserving name/photo edits', async () => {
    const { rows } = await db.query(`SELECT
      has_column_privilege('authenticated','payment_accounts','balance_paisa','UPDATE') balance,
      has_column_privilege('authenticated','payment_accounts','current_balance','INSERT') fake_balance,
      has_column_privilege('authenticated','payment_accounts','name','UPDATE') rename,
      has_column_privilege('authenticated','profiles','role','UPDATE') promote,
      has_column_privilege('authenticated','profiles','full_name','UPDATE') display_name`);
    expect(rows[0]).toEqual({ balance: false, fake_balance: false, rename: true, promote: false, display_name: true });
  });

  it('provisioning mirrors the demoted canonical role without restoring OWNER', async () => {
    await db.exec('SET ROLE authenticated; SELECT private.ensure_my_profile(); RESET ROLE;');
    expect((await db.query('SELECT role FROM public.organization_members')).rows).toEqual([{ role: 'CASHIER' }]);
    expect((await db.query('SELECT role FROM public.shop_members')).rows).toEqual([{ role: 'CASHIER' }]);
  });

  it('cannot recreate deleted membership from the old profile', async () => {
    await db.exec('DELETE FROM public.organization_members; SET ROLE authenticated;');
    await expect(db.query('SELECT private.ensure_my_profile()')).rejects.toThrow(/active invitation/);
    await db.exec('RESET ROLE;');
    expect((await db.query('SELECT count(*)::int n FROM public.organization_members')).rows[0]).toEqual({ n: 0 });
  });

  it('preserves a queued transfer business date rather than replacing it on replay', async () => {
    await db.exec(`CREATE TRIGGER test_transfer BEFORE INSERT OR UPDATE ON public.account_transfers FOR EACH ROW EXECUTE FUNCTION private.protect_account_transfer();
      INSERT INTO public.account_transfers VALUES(gen_random_uuid(),'${shop}',gen_random_uuid(),gen_random_uuid(),1,'2026-10-01','${actor}',false,'ACTIVE',NULL,NULL,NULL);`);
    expect((await db.query("SELECT date::text d,account_posted FROM public.account_transfers")).rows[0])
      .toEqual({ d: '2026-10-01', account_posted: true });
    await expect(db.query("UPDATE public.account_transfers SET amount=2")).rejects.toThrow(/identity cannot be edited/);
  });

  it('new Auth registration creates no shop, account or owner membership', async () => {
    await db.exec(`CREATE TRIGGER test_signup AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user_registration();
      INSERT INTO auth.users VALUES(gen_random_uuid());`);
    expect((await db.query('SELECT count(*)::int n FROM public.organizations')).rows[0]).toEqual({ n: 1 });
    expect((await db.query('SELECT count(*)::int n FROM public.organization_members')).rows[0]).toEqual({ n: 0 });
  });
});

import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { OWNER, CASHIER, OUTSIDER, SHOP, OTHER, SESSION } from './inventoryDatabase';
export { OWNER, CASHIER, OUTSIDER, SHOP, OTHER, SESSION };
export async function ledgerMateDatabase() {
  const db = await PGlite.create();
  await db.exec(readFileSync(new URL('./inventory_bootstrap.sql', import.meta.url), 'utf8'));
  await db.exec(`
    ALTER TABLE organizations ADD COLUMN timezone TEXT DEFAULT 'Asia/Karachi';
    CREATE TABLE profiles(id UUID PRIMARY KEY,organization_id UUID);
    INSERT INTO profiles VALUES('${OWNER}','${SHOP}'),('${CASHIER}','${SHOP}'),('${OUTSIDER}','${OTHER}');
    CREATE TABLE categories(id UUID PRIMARY KEY,organization_id UUID,name TEXT);
    CREATE TABLE payment_accounts(id UUID PRIMARY KEY,organization_id UUID,name TEXT,type TEXT,balance_paisa BIGINT,is_active BOOLEAN DEFAULT true);
    CREATE TABLE transactions(id UUID PRIMARY KEY DEFAULT gen_random_uuid(),organization_id UUID,account_id UUID,category_id UUID,
      type TEXT,amount_paisa BIGINT,adjustment_dir TEXT,business_date DATE,device_entry_time TIMESTAMPTZ DEFAULT now(),note TEXT,raw_text TEXT,status TEXT DEFAULT 'active');
    CREATE TABLE ai_accountant_conversations(id UUID PRIMARY KEY DEFAULT gen_random_uuid(),organization_id UUID,user_id UUID,updated_at TIMESTAMPTZ DEFAULT now(),
      CONSTRAINT ai_accountant_conversations_org_user_unique UNIQUE(organization_id,user_id));
    INSERT INTO ai_accountant_conversations(organization_id,user_id) VALUES('${SHOP}','${OWNER}');
  `);
  const directory = new URL('../../supabase/migrations/', import.meta.url);
  for (const name of readdirSync(directory).filter(name => /_ledger_mate_server_(access|snapshot)\.sql$/.test(name)).sort()) {
    await db.exec(readFileSync(new URL(name, directory), 'utf8'));
  }
  async function identity(user = OWNER, aal = 'aal2') {
    await db.exec('RESET ROLE');
    await db.query("SELECT set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub: user, session_id: SESSION, aal })]);
    await db.exec('SET ROLE authenticated');
  }
  async function admin(sql: string, args: unknown[] = []) {
    await db.exec('RESET ROLE');
    try { return (await db.query<any>(sql, args)).rows; }
    finally { await db.exec('SET ROLE authenticated'); }
  }
  const begin = async (kind = 'chat', id = crypto.randomUUID()) => ({ id, ...(await db.query<{ result: any }>(
    'SELECT public.ledger_mate_begin($1,$2) result', [id, kind])).rows[0].result });
  const finish = (id: string) => db.query('SELECT public.ledger_mate_finish($1)', [id]);
  const snapshot = async (id: string, periods: unknown[] = [], terms: string[] = [], balances = false, details = false) => (
    await db.query<{ result: any }>(`SELECT public.ledger_mate_snapshot($1,$2::jsonb,
      ARRAY(SELECT jsonb_array_elements_text($3::jsonb)),$4,$5) result`, [id, JSON.stringify(periods), JSON.stringify(terms), balances, details])
  ).rows[0].result;
  await identity();
  return { db, identity, admin, begin, finish, snapshot, close: () => db.close() };
}

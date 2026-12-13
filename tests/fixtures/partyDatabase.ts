import { readFileSync, readdirSync } from 'node:fs';
import { inventoryDatabase, SHOP, OTHER } from './inventoryDatabase';
export * from './inventoryDatabase';
export const CASH = '55555555-5555-5555-5555-555555555555';
export const FOREIGN_CASH = '66666666-6666-6666-6666-666666666666';
export async function partyDatabase() {
  const f = await inventoryDatabase();
  async function execAdmin(sql: string) {
    await f.db.exec('RESET ROLE');
    try { await f.db.exec(sql); } finally { await f.db.exec('SET ROLE authenticated'); }
  }
  const baseline = readFileSync(new URL('../../supabase/migrations/20261016094952_shop_pro_launch_baseline.sql', import.meta.url), 'utf8');
  await execAdmin(`
    ALTER TABLE organizations ADD COLUMN timezone TEXT NOT NULL DEFAULT 'Asia/Karachi';
    CREATE TABLE payment_accounts(id UUID PRIMARY KEY, organization_id UUID REFERENCES organizations(id), name TEXT,
      balance_paisa BIGINT NOT NULL DEFAULT 0, current_balance NUMERIC NOT NULL DEFAULT 0, opening_balance NUMERIC NOT NULL DEFAULT 0,
      is_active BOOLEAN NOT NULL DEFAULT true, is_default BOOLEAN NOT NULL DEFAULT false,
      UNIQUE(id,organization_id));
    CREATE TABLE transactions(id UUID PRIMARY KEY);
    CREATE TABLE account_transfers(id UUID PRIMARY KEY);
    ${baseline.match(/CREATE TABLE IF NOT EXISTS public.account_ledger_entries \([\s\S]*?\n\);/)![0]}
    ${baseline.match(/CREATE OR REPLACE FUNCTION public.sync_payment_account_balance\(\)[\s\S]*?\$\$;/)![0]}
    CREATE TRIGGER trg_sync_payment_account_balance BEFORE INSERT OR UPDATE ON payment_accounts
      FOR EACH ROW EXECUTE FUNCTION public.sync_payment_account_balance();
    INSERT INTO payment_accounts(id,organization_id,name,balance_paisa,current_balance) VALUES
      ('${CASH}','${SHOP}','Cash',100000,1000),('${FOREIGN_CASH}','${OTHER}','Other cash',0,0);
    INSERT INTO account_ledger_entries(organization_id,account_id,entry_type,amount_paisa,balance_after_paisa,business_date)
      VALUES('${SHOP}','${CASH}','OPENING_BALANCE',100000,100000,'2026-01-01');
  `);
  const directory = new URL('../../supabase/migrations/', import.meta.url);
  for (const name of readdirSync(directory).filter(name => /(_party_credit_(books|commands|reads)|_linked_stock_documents)\.sql$/.test(name)).sort()) {
    await execAdmin(readFileSync(new URL(name, directory), 'utf8'));
  }
  return { ...f,
    write: (action: string, data: unknown, operation = crypto.randomUUID(), org = SHOP) => f.rpc('party_write', [org, operation, action, JSON.stringify(data)]),
    stockWrite: (data: unknown, operation = crypto.randomUUID(), org = SHOP) => f.rpc('party_stock_write', [org, operation, JSON.stringify(data)]),
    read: (query: unknown = {}, org = SHOP) => f.rpc('party_read', [org, JSON.stringify(query)]),
  };
}

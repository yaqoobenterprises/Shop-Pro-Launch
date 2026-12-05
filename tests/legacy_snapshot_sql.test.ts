// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { DAY, FINANCE_SHOP, financeDatabase, OTHER_SHOP, OWNER } from './fixtures/financeDatabase';

describe('server historical export scope', () => {
  let f: Awaited<ReturnType<typeof financeDatabase>>;
  afterEach(async () => { await f?.close(); });
  it('keeps labels and records in the same snapshot, preserves voids and excludes unrelated and unassigned history', async () => {
    f = await financeDatabase();
    await f.admin(`ALTER TABLE transactions ADD COLUMN account_id UUID,ADD COLUMN category_id UUID,ADD COLUMN raw_text TEXT,ADD COLUMN note TEXT,ADD COLUMN device_entry_time TIMESTAMPTZ DEFAULT now(),ADD COLUMN created_by UUID`);
    await f.admin(`CREATE TABLE categories(id UUID PRIMARY KEY,organization_id UUID,name TEXT)`);
    await f.admin(`CREATE TABLE payment_accounts(id UUID PRIMARY KEY,organization_id UUID,name TEXT);`);
    const category = crypto.randomUUID(), account = crypto.randomUUID();
    await f.admin('INSERT INTO categories VALUES($1,$2,$3)', [category, FINANCE_SHOP, 'Typing']);
    await f.admin('INSERT INTO payment_accounts VALUES($1,$2,$3)', [account, FINANCE_SHOP, 'Legacy drawer']);
    for (const org of [FINANCE_SHOP, OTHER_SHOP, null]) await f.admin(`INSERT INTO transactions(organization_id,type,status,business_date,amount_paisa,account_id,category_id,raw_text,created_by)
      VALUES($1,'income','voided',$2,9007199254740991,$3,$4,'Typing %_ (agreement)',$5)`, [org, DAY, account, category, OWNER]);
    const read = (filter: object) => f.rpc('legacy_transaction_snapshot', [FINANCE_SHOP, JSON.stringify(filter)]);
    const all = await read({ status: 'all' });
    expect(all).toMatchObject({ source: 'CLOUD', complete: true, totalCount: '1' });
    expect(all.rows[0]).toMatchObject({ category_name: 'Typing', account_name: 'Legacy drawer', amount_paisa: '9007199254740991', organization_id: FINANCE_SHOP, status: 'voided' });
    expect((await read({ status: 'active' })).rows).toEqual([]);
    expect((await read({ searchQuery: '%_ (agreement)' })).totalCount).toBe('1');
    expect((await read({ searchQuery: 'nonexistent' })).totalCount).toBe('0');
  });
});

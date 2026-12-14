// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const migrations = new URL('../supabase/migrations/', import.meta.url);
const db = new PGlite({ extensions: { uuid_ossp } });
const owner = randomUUID();
const otherOwner = randomUUID();
const cashier = randomUUID();
const paper = randomUUID();
const printing = randomUUID();
const customer = randomUUID();
const vendor = randomUUID();
const opening = randomUUID();
const purchase = randomUUID();
const sale = randomUUID();
const day = '2026-01-10';
let shop: string;
let otherShop: string;
let account: string;
let otherAccount: string;

async function identity(user: string, aal = 'aal1') {
  await db.exec('SET ROLE authenticated');
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claim.aal', $2, false)", [user, aal]);
}
const item = (id: string, name: string, kind = 'stock', recipe: unknown[] = []) =>
  db.query('SELECT public.save_inventory_item($1, $2, $3, $4, $5, $6)', [shop, id, kind, name, 'unit', JSON.stringify(recipe)]);
const document = (id: string, kind: string, lines: unknown[], extra: Record<string, unknown> = {}) =>
  db.query('SELECT public.record_inventory_document($1, $2, $3)', [
    shop, id, JSON.stringify({ kind, business_date: day, lines, ...extra }),
  ]);
const line = (item_id: string, quantity: string, unit_price_paisa: number) => ({ item_id, quantity, unit_price_paisa });
const pay = (id: string, target: string, amount: number, accountId = account, paidOn = day) =>
  db.query('SELECT public.record_inventory_payment($1, $2, $3, $4, $5, $6)', [shop, id, target, accountId, paidOn, amount]);
const balance = () => db.query('SELECT balance_paisa FROM public.payment_accounts WHERE id = $1', [account]);
const stock = () => db.query('SELECT quantity, value_paisa FROM public.inventory_items WHERE id = $1', [paper]);
const outstanding = (id: string) => db.query('SELECT paid_paisa, due_paisa, cogs_paisa FROM public.inventory_document_balances WHERE id = $1', [id]);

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
  await db.query("INSERT INTO auth.users(id,email) VALUES ($1,'owner@example.test'),($2,'other@example.test'),($3,'cashier@example.test')",
    [owner, otherOwner, cashier]);
  const shops = await db.query<{ id: string; organization_id: string }>(
    'SELECT id, organization_id FROM public.profiles WHERE id IN ($1,$2)', [owner, otherOwner]);
  shop = shops.rows.find(row => row.id === owner)!.organization_id;
  otherShop = shops.rows.find(row => row.id === otherOwner)!.organization_id;
  await db.query("INSERT INTO public.organization_members(organization_id,user_id,role) VALUES ($1,$2,'CASHIER')", [shop, cashier]);
  await db.query("UPDATE public.profiles SET organization_id = $1, role = 'CASHIER' WHERE id = $2", [shop, cashier]);
  const accounts = await db.query<{ id: string; organization_id: string }>(
    'SELECT id, organization_id FROM public.payment_accounts WHERE organization_id IN ($1,$2) AND is_default', [shop, otherShop]);
  account = accounts.rows.find(row => row.organization_id === shop)!.id;
  otherAccount = accounts.rows.find(row => row.organization_id === otherShop)!.id;
  await identity(owner);
}, 60_000);

afterAll(async () => { await db.close(); });

describe('inventory posting on the launch schema', () => {
  it('uses opening counts and weighted costs, posts sale and bill balances, and settles against the existing accounts', async () => {
    await item(paper, 'Paper');
    await item(printing, 'Printing', 'service', [{ item_id: paper, quantity: '1.5' }]);
    await db.query("SELECT public.save_inventory_party($1,$2,'vendor','Paper vendor'), public.save_inventory_party($1,$3,'customer','Print customer')", [shop, vendor, customer]);

    await document(opening, 'opening', [line(paper, '10', 100)]);
    expect((await stock()).rows).toEqual([{ quantity: '10.0000', value_paisa: 1000 }]);
    expect((await balance()).rows).toEqual([{ balance_paisa: 0 }]);

    const bill = { party_id: vendor, paid_paisa: 500, account_id: account };
    await document(purchase, 'purchase', [line(paper, '10', 200)], bill);
    await document(purchase, 'purchase', [line(paper, '10', 200)], bill);
    await expect(document(purchase, 'purchase', [line(paper, '9', 200)], bill)).rejects.toThrow('already used');
    expect((await stock()).rows).toEqual([{ quantity: '20.0000', value_paisa: 3000 }]);
    expect((await outstanding(purchase)).rows).toEqual([{ paid_paisa: 500, due_paisa: 1500, cogs_paisa: 0 }]);

    await document(sale, 'sale', [line(paper, '2', 300), line(printing, '4', 400)], { party_id: customer });
    expect((await stock()).rows).toEqual([{ quantity: '12.0000', value_paisa: 1800 }]);
    expect((await outstanding(sale)).rows).toEqual([{ paid_paisa: 0, due_paisa: 2200, cogs_paisa: 1200 }]);
    expect((await balance()).rows).toEqual([{ balance_paisa: -500 }]);

    const receipt = randomUUID();
    await pay(receipt, sale, 700);
    await pay(receipt, sale, 700);
    await expect(pay(receipt, sale, 701)).rejects.toThrow('already used');
    await expect(pay(randomUUID(), sale, 1501)).rejects.toThrow('outstanding balance');
    await pay(randomUUID(), sale, 1500);
    await pay(randomUUID(), purchase, 1500);
    expect((await outstanding(sale)).rows).toEqual([{ paid_paisa: 2200, due_paisa: 0, cogs_paisa: 1200 }]);
    expect((await outstanding(purchase)).rows).toEqual([{ paid_paisa: 2000, due_paisa: 0, cogs_paisa: 0 }]);
    expect((await stock()).rows).toEqual([{ quantity: '12.0000', value_paisa: 1800 }]);
    expect((await balance()).rows).toEqual([{ balance_paisa: 200 }]);
    const ledger = await db.query('SELECT count(*)::int AS rows, sum(amount_paisa)::bigint AS total FROM public.account_ledger_entries WHERE inventory_payment_id IS NOT NULL');
    expect(ledger.rows).toEqual([{ rows: 4, total: 200 }]);
    expect((await db.query('SELECT id FROM public.transactions')).rows).toEqual([]);
  });

  it('keeps ordinary Cash Book posting on the same account ledger', async () => {
    const id = randomUUID();
    const categories = await db.query<{ id: string }>(
      "SELECT id FROM public.categories WHERE organization_id = $1 AND kind = 'expense' LIMIT 1", [shop],
    );
    await db.query(`
      INSERT INTO public.transaction_drafts(
        id,organization_id,type,amount_paisa,category_id,business_date,device_entry_time,raw_text,
        created_by,created_by_name,idempotency_key
      ) VALUES ($1,$2,'expense',50,$3,current_date,now(),'Office expense',$4,'Owner',$5)
    `, [id, shop, categories.rows[0].id, owner, `draft-${id}`]);
    await db.query('SELECT public.post_transaction_draft($1,$2)', [id, account]);
    expect((await balance()).rows).toEqual([{ balance_paisa: 150 }]);
    expect((await stock()).rows).toEqual([{ quantity: '12.0000', value_paisa: 1800 }]);
    const total = await db.query(
      'SELECT sum(amount_paisa)::bigint AS total FROM public.account_ledger_entries WHERE account_id = $1', [account],
    );
    expect(total.rows).toEqual([{ total: 150 }]);
  });

  it('rolls back all lines and account effects when one item, account, or credit contact is invalid', async () => {
    await item(paper, 'Paper');
    await item(printing, 'Printing', 'service', [{ item_id: paper, quantity: '1.5' }]);
    const before = (await stock()).rows;
    const beforeBalance = (await balance()).rows;
    const id = randomUUID();
    await expect(document(id, 'sale', [line(paper, '1', 400), line(printing, '100', 400)], {
      account_id: account, paid_paisa: 40_400,
    })).rejects.toThrow('Insufficient stock');
    await expect(document(id, 'sale', [line(paper, '1', 400)], {
      account_id: otherAccount, paid_paisa: 400,
    })).rejects.toThrow();
    await expect(document(id, 'sale', [line(paper, '1', 400)])).rejects.toThrow('name the contact');
    expect((await stock()).rows).toEqual(before);
    expect((await balance()).rows).toEqual(beforeBalance);
    expect((await outstanding(id)).rows).toEqual([]);
  });

  it('retains the final rounding residual and supports a counted reduction to zero', async () => {
    const spare = randomUUID();
    await item(spare, 'Card');
    await document(randomUUID(), 'opening', [line(spare, '3', 1)]);
    await document(randomUUID(), 'purchase', [line(spare, '1', 2)], { party_id: vendor });
    await document(randomUUID(), 'sale', [line(spare, '1', 7)], { party_id: customer });
    await document(randomUUID(), 'count', [line(spare, '0', 0)], { note: 'Count found no cards' });
    const exact = await db.query('SELECT quantity, value_paisa FROM public.inventory_items WHERE id = $1', [spare]);
    expect(exact.rows).toEqual([{ quantity: '0.0000', value_paisa: 0 }]);
    const sums = await db.query(
      'SELECT sum(quantity_change)::numeric AS quantity, sum(value_change_paisa)::bigint AS value FROM public.inventory_movements WHERE item_id = $1', [spare]);
    expect(sums.rows).toEqual([{ quantity: '0.0000', value: 0 }]);
  });

  it('requires shop membership, a write role, and verified MFA where enrolled', async () => {
    await identity(cashier);
    await expect(item(randomUUID(), 'Restricted')).rejects.toThrow('owner or manager');
    await identity(otherOwner);
    expect((await db.query('SELECT id FROM public.inventory_items WHERE organization_id = $1', [shop])).rows).toEqual([]);
    await expect(item(randomUUID(), 'Out of shop')).rejects.toThrow('owner or manager');
    await db.exec('RESET ROLE');
    await db.query("INSERT INTO auth.mfa_factors(user_id,status) VALUES ($1,'verified')", [owner]);
    await identity(owner);
    expect((await db.query('SELECT id FROM public.inventory_items WHERE organization_id = $1', [shop])).rows).toEqual([]);
    await expect(item(randomUUID(), 'MFA required')).rejects.toThrow('authenticator verification');
    await identity(owner, 'aal2');
    await expect(db.query('UPDATE public.inventory_items SET quantity = 999 WHERE id = $1', [paper])).rejects.toThrow('permission denied');
    expect((await stock()).rows).toHaveLength(1);
  });
});


const reversePayment = (id: string, payment: string, reason = 'Wrong payment account') =>
  db.query('SELECT public.reverse_inventory_payment($1,$2,$3,$4)', [shop, id, payment, reason]);
const reverseDocument = (id: string, target: string, revision: number, reason = 'Duplicate document') =>
  db.query('SELECT public.reverse_inventory_document($1,$2,$3,$4,$5)', [shop, id, target, reason, revision]);
async function today() {
  return (await db.query<{ date: string }>("SELECT (now() AT TIME ZONE 'Asia/Karachi')::date::text AS date")).rows[0].date;
}

describe('correcting posted inventory records', () => {
  it('reverses one receipt against its original account and reopens just that amount', async () => {
    const receipt = (await db.query<{ id: string }>(
      'SELECT id FROM public.inventory_payments WHERE document_id = $1 AND amount_paisa = 700', [sale],
    )).rows[0].id;
    const reversal = randomUUID();
    await db.exec('RESET ROLE');
    await db.query('UPDATE public.payment_accounts SET is_active = false WHERE id = $1', [account]);
    await identity(owner, 'aal2');
    try {
      await reversePayment(reversal, receipt);
      await reversePayment(reversal, receipt);
      await expect(reversePayment(reversal, receipt, 'Changed reason')).rejects.toThrow('already used');
      await expect(reversePayment(randomUUID(), receipt)).rejects.toThrow('already been reversed');
      await expect(reversePayment(randomUUID(), reversal)).rejects.toThrow('original payment');
      expect((await outstanding(sale)).rows).toEqual([{ paid_paisa: 1500, due_paisa: 700, cogs_paisa: 1200 }]);
      expect((await balance()).rows).toEqual([{ balance_paisa: -550 }]);
      const entries = await db.query(
        'SELECT amount_paisa, entry_type FROM public.account_ledger_entries WHERE inventory_payment_id = $1', [reversal],
      );
      expect(entries.rows).toEqual([{ amount_paisa: -700, entry_type: 'REVERSAL' }]);
      expect((await stock()).rows).toEqual([{ quantity: '12.0000', value_paisa: 1800 }]);
    } finally {
      await db.exec('RESET ROLE');
      await db.query('UPDATE public.payment_accounts SET is_active = true WHERE id = $1', [account]);
      await identity(owner, 'aal2');
    }
    await expect(pay(randomUUID(), sale, 700)).rejects.toThrow('precedes a payment reversal');
    await pay(randomUUID(), sale, 700, account, await today());
    expect((await outstanding(sale)).rows).toEqual([{ paid_paisa: 2200, due_paisa: 0, cogs_paisa: 1200 }]);
  });

  it('rejects stale reviews and dependent stock movements without changing any balances', async () => {
    await expect(reverseDocument(randomUUID(), sale, 2)).rejects.toThrow('Payments changed');
    await expect(reverseDocument(randomUUID(), purchase, 2)).rejects.toThrow('Later inventory activity');
    expect((await stock()).rows).toEqual([{ quantity: '12.0000', value_paisa: 1800 }]);
    expect((await balance()).rows).toEqual([{ balance_paisa: 150 }]);
    expect((await db.query('SELECT id FROM public.inventory_document_reversals')).rows).toEqual([]);
  });

  it('rolls back stock, history, and payments when a reversal cannot finish', async () => {
    await db.exec('RESET ROLE');
    await db.exec(`
      CREATE FUNCTION public.reject_fixture_reversal() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'Fixture account ledger failure'; END $$;
      CREATE TRIGGER reject_fixture_reversal BEFORE INSERT ON public.account_ledger_entries
      FOR EACH ROW WHEN (NEW.entry_type = 'REVERSAL') EXECUTE FUNCTION public.reject_fixture_reversal();
    `);
    await identity(owner, 'aal2');
    try {
      await expect(reverseDocument(randomUUID(), sale, 4)).rejects.toThrow('Fixture account ledger failure');
      expect((await stock()).rows).toEqual([{ quantity: '12.0000', value_paisa: 1800 }]);
      expect((await balance()).rows).toEqual([{ balance_paisa: 150 }]);
      expect((await db.query('SELECT id FROM public.inventory_document_reversals')).rows).toEqual([]);
      expect((await outstanding(sale)).rows).toEqual([{ paid_paisa: 2200, due_paisa: 0, cogs_paisa: 1200 }]);
    } finally {
      await db.exec('RESET ROLE');
      await db.exec('DROP TRIGGER reject_fixture_reversal ON public.account_ledger_entries; DROP FUNCTION public.reject_fixture_reversal()');
      await identity(owner, 'aal2');
    }
  });

  it('reverses a sale and then its purchase at their exact recorded values', async () => {
    const saleReversal = randomUUID();
    await reverseDocument(saleReversal, sale, 4);
    await reverseDocument(saleReversal, sale, 4);
    await expect(reverseDocument(saleReversal, sale, 3)).rejects.toThrow('already used');
    await expect(reverseDocument(randomUUID(), sale, 4)).rejects.toThrow('already been reversed');
    expect((await stock()).rows).toEqual([{ quantity: '20.0000', value_paisa: 3000 }]);
    expect((await outstanding(sale)).rows).toEqual([{ paid_paisa: 0, due_paisa: 0, cogs_paisa: 1200 }]);
    expect((await balance()).rows).toEqual([{ balance_paisa: -2050 }]);
    await expect(pay(randomUUID(), sale, 1, account, await today())).rejects.toThrow('document has been reversed');
    const restored = await db.query(
      'SELECT sum(quantity_change) AS quantity, sum(value_change_paisa)::bigint AS value FROM public.inventory_movements WHERE document_reversal_id = $1', [saleReversal],
    );
    expect(restored.rows).toEqual([{ quantity: '8.0000', value: 1200 }]);

    const purchaseReversal = randomUUID();
    await reverseDocument(purchaseReversal, purchase, 2);
    expect((await outstanding(purchase)).rows).toEqual([{ paid_paisa: 0, due_paisa: 0, cogs_paisa: 0 }]);
    expect((await stock()).rows).toEqual([{ quantity: '10.0000', value_paisa: 1000 }]);
    expect((await balance()).rows).toEqual([{ balance_paisa: -50 }]);
    const audit = await db.query(`
      SELECT sum(e.amount_paisa)::bigint AS amount, count(*)::int AS count
      FROM public.account_ledger_entries e JOIN public.inventory_payments p ON p.id = e.inventory_payment_id
      WHERE p.document_reversal_id = $1
    `, [purchaseReversal]);
    expect(audit.rows).toEqual([{ amount: 2000, count: 2 }]);
    await expect(document(randomUUID(), 'sale', [line(paper, '1', 100)], { party_id: customer })).rejects.toThrow('precedes posted inventory activity');
  });

  it('keeps anonymous cash sales attributable by requiring a whole-document reversal', async () => {
    const anonymousSale = randomUUID();
    await document(anonymousSale, 'sale', [line(paper, '1', 400)],
      { business_date: await today(), paid_paisa: 400, account_id: account });
    await expect(reversePayment(randomUUID(), anonymousSale)).rejects.toThrow('Reverse the whole document');
    await reverseDocument(randomUUID(), anonymousSale, 1);
    expect((await stock()).rows).toEqual([{ quantity: '10.0000', value_paisa: 1000 }]);
    expect((await balance()).rows).toEqual([{ balance_paisa: -50 }]);
  });

  it('posts actual service materials instead of the preset and reverses the recorded quantities', async () => {
    const id = randomUUID();
    const payload = {
      kind: 'sale', business_date: await today(), paid_paisa: 1200, account_id: account,
      lines: [{ ...line(printing, '3', 400), materials_used: [{ item_id: paper, quantity: '2.5' }] }],
    };
    const post = (key: string, next: unknown = payload) =>
      db.query('SELECT public.record_inventory_sale_with_materials($1,$2,$3)', [shop, key, JSON.stringify(next)]);
    await post(id);
    await post(id);
    expect((await stock()).rows).toEqual([{ quantity: '7.5000', value_paisa: 750 }]);
    expect((await outstanding(id)).rows).toEqual([{ paid_paisa: 1200, due_paisa: 0, cogs_paisa: 250 }]);
    expect((await balance()).rows).toEqual([{ balance_paisa: 1150 }]);

    const withMaterials = (materials_used: unknown) => ({
      ...payload, lines: [{ ...line(paper, '1', 100) }, { ...line(printing, '3', 400), materials_used }],
    });
    await expect(post(randomUUID(), withMaterials([{ item_id: paper, quantity: '1000' }]))).rejects.toThrow('Insufficient stock');
    await expect(post(randomUUID(), withMaterials([{ item_id: paper, quantity: '0.00001' }]))).rejects.toThrow('up to four decimals');
    await expect(post(randomUUID(), withMaterials([
      { item_id: paper, quantity: '1' }, { item_id: paper, quantity: '2' },
    ]))).rejects.toThrow('Choose each actual material once');
    await expect(post(randomUUID(), withMaterials([{ item_id: printing, quantity: '1' }]))).rejects.toThrow('Choose a stock item');
    expect((await stock()).rows).toEqual([{ quantity: '7.5000', value_paisa: 750 }]);
    expect((await balance()).rows).toEqual([{ balance_paisa: 1150 }]);
    await reverseDocument(randomUUID(), id, 1);
    expect((await stock()).rows).toEqual([{ quantity: '10.0000', value_paisa: 1000 }]);
    expect((await balance()).rows).toEqual([{ balance_paisa: -50 }]);
  });

  it('requires the same active roles and MFA for reversals', async () => {
    await identity(otherOwner);
    expect((await db.query('SELECT id FROM public.inventory_document_reversals WHERE organization_id = $1', [shop])).rows).toEqual([]);
    await expect(reverseDocument(randomUUID(), purchase, 2)).rejects.toThrow('owner or manager');
    await identity(cashier);
    await expect(reversePayment(randomUUID(), purchase)).rejects.toThrow('owner or manager');
    await identity(owner);
    await expect(reversePayment(randomUUID(), purchase)).rejects.toThrow('authenticator verification');
    await identity(owner, 'aal2');
  });
});

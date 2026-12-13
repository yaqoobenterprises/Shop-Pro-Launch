// @vitest-environment node
import { afterEach, beforeEach, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { accountingDatabase, accountingChart, cashJournal, ACCOUNTING_OWNER, ACCOUNTING_OTHER } from './fixtures/accountingDatabase';

const ORG = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', OTHER_ORG = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const CASH = '55555555-5555-5555-5555-555555555555', OTHER_CASH = '66666666-6666-6666-6666-666666666666';
const TX = '77777777-7777-7777-7777-777777777777', CAT = '88888888-8888-8888-8888-888888888888';
let f: Awaited<ReturnType<typeof accountingDatabase>>;
const mappedCash = { id: 'legacy-cash', code: '1190', name: 'Imported cash', type: 'asset', parentId: 'assets', posting: true, active: true, cash: true, legacyAccountId: CASH };

beforeEach(async () => {
  f = await accountingDatabase();
  await f.db.exec('RESET ROLE');
  await f.db.exec(`CREATE TABLE public.organizations(id uuid PRIMARY KEY,name text);
    CREATE TABLE public.organization_members(organization_id uuid,user_id uuid,role text,is_active boolean);
    CREATE TABLE public.categories(id uuid PRIMARY KEY,organization_id uuid,name text);
    CREATE TABLE public.payment_accounts(id uuid PRIMARY KEY,organization_id uuid,name text,type text,opening_balance numeric,balance_paisa bigint);
    CREATE TABLE public.transactions(id uuid PRIMARY KEY,organization_id uuid,type text,status text,account_id uuid,amount_paisa bigint,business_date date,account_posted boolean,note text);
    CREATE TABLE public.account_transfers(id uuid PRIMARY KEY,organization_id uuid,date date,amount numeric,status text,account_posted boolean,from_account_id uuid,to_account_id uuid);
    CREATE TABLE public.account_ledger_entries(id uuid PRIMARY KEY,organization_id uuid,account_id uuid,amount_paisa bigint,transaction_id uuid,transfer_id uuid);
    CREATE TABLE public.party_documents(id uuid PRIMARY KEY,organization_id uuid);
    CREATE TABLE public.transaction_drafts(id uuid PRIMARY KEY,organization_id uuid,type text,amount_paisa bigint,business_date date,category_id uuid,adjustment_dir text,idempotency_key text,raw_text text,created_at timestamptz DEFAULT now());
    INSERT INTO public.organizations VALUES('${ORG}','Synthetic legacy shop'),('${OTHER_ORG}','Other legacy shop');
    INSERT INTO public.organization_members VALUES('${ORG}','${ACCOUNTING_OWNER}','OWNER',true),('${OTHER_ORG}','${ACCOUNTING_OTHER}','OWNER',true);
    INSERT INTO public.categories VALUES('${CAT}','${ORG}','Service income');
    INSERT INTO public.payment_accounts VALUES('${CASH}','${ORG}','Cash','CASH',0,10000),('${OTHER_CASH}','${OTHER_ORG}','Other cash','CASH',0,0);
    INSERT INTO public.transactions VALUES('${TX}','${ORG}','income','active','${CASH}',10000,'2026-12-01',true,'Original source');
    INSERT INTO public.account_ledger_entries VALUES(gen_random_uuid(),'${ORG}','${CASH}',10000,'${TX}',NULL);
    CREATE FUNCTION public.cutover_test_legacy_post(org uuid,account uuid,amount bigint) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
    DECLARE tx uuid:=gen_random_uuid();
    BEGIN
      INSERT INTO public.transactions(id,organization_id,type,status,account_id,amount_paisa,business_date,account_posted,note) VALUES(tx,org,'income','active',account,amount,'2026-12-02',true,'Old tab or queued replay');
      INSERT INTO public.account_ledger_entries VALUES(gen_random_uuid(),org,account,amount,tx,NULL);
      UPDATE public.payment_accounts SET balance_paisa=balance_paisa+amount WHERE id=account;
    END $$;
    GRANT EXECUTE ON FUNCTION public.cutover_test_legacy_post(uuid,uuid,bigint) TO authenticated;
    ALTER TABLE transactions ADD COLUMN idempotency_key text, ADD COLUMN category_id uuid, ADD COLUMN adjustment_dir text;
    UPDATE transactions SET idempotency_key='posted-'||id;`);
  const directory = new URL('../supabase/migrations/', import.meta.url);
  for (const migration of readdirSync(directory).filter(name => /_accounting_(legacy_cutover|source_draft_preservation)\.sql$/.test(name)).sort()) {
    await f.db.exec(readFileSync(new URL(migration, directory), 'utf8'));
  }
  await f.db.exec('SET ROLE authenticated');
});
afterEach(async () => { await f?.close(); });

async function payload(org = ORG) {
  const rows = async (table: string) => f.admin(`SELECT to_jsonb(t) row FROM public.${table} t WHERE organization_id=$1 ORDER BY id`, [org]);
  const source = { organizationId: org, capturedAt: '2026-12-13T10:00:00Z',
    transactions: (await rows('transactions')).map(row => row.row), transfers: (await rows('account_transfers')).map(row => row.row),
    movements: (await rows('account_ledger_entries')).map(row => row.row), paymentAccounts: (await rows('payment_accounts')).map(row => row.row), categories: (await rows('categories')).map(row => row.row), drafts: (await rows('transaction_drafts')).map(row => row.row) };
  const journal = cashJournal(`legacy-transaction-${TX}`);
  journal.lines[0].accountId = mappedCash.id;
  return { accounts: [...accountingChart, mappedCash], journals: [{ ...journal, sourceId: TX }],
    importArchives: [{ id: 'source-archive', fileHash: 'c'.repeat(64), fileName: 'synthetic.csv', importedAt: '2026-12-13T10:00:00Z', rows: [{ kind: 'authoritative-supplement', json: JSON.stringify(source) }] }] };
}
const migrate = (data: unknown, operation = crypto.randomUUID(), expected = 0) => f.rpc('accounting_migrate_legacy', [f.bookId, operation, expected, JSON.stringify(data)]);

it('atomically migrates a verified source, fences old tabs and queued writes, and keeps the new book writable', async () => {
  await f.admin("UPDATE accounting_books SET name='My business' WHERE id=$1", [f.bookId]);
  const data = await payload(), operation = crypto.randomUUID();
  const saved = await migrate(data, operation);
  expect(await migrate(data, operation)).toEqual(saved);
  expect((await f.read()).journals).toHaveLength(1);
  expect((await f.read()).name).toBe('Synthetic legacy shop');
  await expect(f.rpc('cutover_test_legacy_post', [ORG, CASH, 500])).rejects.toThrow(/read-only/);
  await expect(f.admin('UPDATE public.transactions SET amount_paisa=1 WHERE id=$1', [TX])).rejects.toThrow(/read-only/);
  await expect(f.admin('DELETE FROM public.transactions WHERE id=$1', [TX])).rejects.toThrow(/read-only/);
  expect((await f.admin('SELECT balance_paisa FROM payment_accounts WHERE id=$1', [CASH]))[0].balance_paisa).toBe(10000);
  await f.write('POST', { journal: cashJournal('new-book-post') }, crypto.randomUUID(), saved.revision);
  expect((await f.read()).journals).toHaveLength(2);
  await f.rpc('cutover_test_legacy_post', [OTHER_ORG, OTHER_CASH, 7]);
  expect((await f.admin('SELECT balance_paisa FROM payment_accounts WHERE id=$1', [OTHER_CASH]))[0].balance_paisa).toBe(7);
  await expect(f.admin('UPDATE organizations SET accounting_cutover_book=NULL WHERE id=$1', [ORG])).rejects.toThrow(/verified accounting migration/);
  await expect(f.admin('DELETE FROM organizations WHERE id=$1', [ORG])).rejects.toThrow(/read-only/);
});

it('rejects a stale source snapshot without importing rows or installing a fence', async () => {
  const data = await payload();
  await f.admin('UPDATE public.transactions SET amount_paisa=10001 WHERE id=$1', [TX]);
  await expect(migrate(data)).rejects.toThrow(/source changed/);
  expect((await f.read()).journals).toHaveLength(0);
  expect((await f.admin('SELECT accounting_cutover_book FROM organizations WHERE id=$1', [ORG]))[0].accounting_cutover_book).toBeNull();
  await f.rpc('cutover_test_legacy_post', [ORG, CASH, 10]);
});

it('migrates uppercase ACTIVE source transfers with exact original directions and both account balances', async () => {
  const bank = '99999999-9999-9999-9999-999999999999', transfer = '99999999-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  await f.admin("UPDATE payment_accounts SET balance_paisa=7500 WHERE id=$1", [CASH]);
  await f.admin("INSERT INTO payment_accounts VALUES($1,$2,'Bank','BANK',0,2500)", [bank, ORG]);
  await f.admin("INSERT INTO account_transfers VALUES($1,$2,'2026-12-02',25,'ACTIVE',true,$3,$4)", [transfer, ORG, CASH, bank]);
  await f.admin('INSERT INTO account_ledger_entries VALUES(gen_random_uuid(),$1,$2,-2500,NULL,$3),(gen_random_uuid(),$1,$4,2500,NULL,$3)', [ORG, CASH, transfer, bank]);
  const data = await payload();
  data.accounts.push({ ...mappedCash, id: 'legacy-bank', code: '1191', name: 'Imported bank', legacyAccountId: bank });
  data.journals.push({ ...cashJournal(`legacy-transfer-${transfer}`, 2500, '2026-12-02'), sourceId: `transfer:${transfer}`, lines: [
    { id: 'transfer-to', accountId: 'legacy-bank', debit: 2500, credit: 0 }, { id: 'transfer-from', accountId: 'legacy-cash', debit: 0, credit: 2500 },
  ] });
  await migrate(data);
  expect((await f.read()).journals).toHaveLength(2);
  expect((await f.read()).name).toBe('Test business');
  await expect(f.admin("UPDATE account_transfers SET status='VOIDED' WHERE id=$1", [transfer])).rejects.toThrow(/read-only/);
});

it('requires ownership of the legacy organization as well as the new book', async () => {
  await expect(migrate(await payload(OTHER_ORG))).rejects.toThrow(/legacy organization owner/);
  await f.admin('UPDATE organization_members SET is_active=false WHERE organization_id=$1', [ORG]);
  await expect(migrate(await payload())).rejects.toThrow(/legacy organization owner/);
});

it('rejects altered migrated amounts and additional unmigrated subsidiary records atomically', async () => {
  const data = await payload(); data.journals[0].lines[0].debit = 9999;
  await expect(migrate(data)).rejects.toThrow(/cash balance/);
  await f.admin('INSERT INTO party_documents VALUES(gen_random_uuid(),$1)', [ORG]);
  await expect(migrate(await payload())).rejects.toThrow(/Additional legacy financial records/);
  expect((await f.read()).journals).toHaveLength(0);
  await f.admin('DELETE FROM party_documents WHERE organization_id=$1', [ORG]);
  await f.write('RECONCILE', { id: 'quiet-before-migration', accountId: 'cash', fromDate: '2026-12-01', toDate: '2026-12-02', statementOpening: 0, statementClosing: 0, lineIds: [] });
  await expect(migrate(await payload(), crypto.randomUUID(), 1)).rejects.toThrow(/empty accounting book/);
});

it('does not expose private fence helpers, anonymous migration or editable cutover proof', async () => {
  await expect(f.db.query('SELECT * FROM private.accounting_legacy_cutovers')).rejects.toThrow(/permission denied/);
  await expect(f.db.query("SELECT private.accounting_source_rows('transactions',$1)", [ORG])).rejects.toThrow(/permission denied/);
  await migrate(await payload());
  await expect(f.admin('DELETE FROM private.accounting_legacy_cutovers WHERE organization_id=$1', [ORG])).rejects.toThrow(/immutable/);
  await f.db.exec('RESET ROLE; SET ROLE anon');
  await expect(migrate({})).rejects.toThrow(/permission denied/);
});

it('preserves unresolved and linked-voided drafts visibly without posting either draft or changing money', async () => {
  const unposted = 'aaaaaaaa-7777-7777-7777-777777777777', linked = 'bbbbbbbb-7777-7777-7777-777777777777', voided = 'cccccccc-7777-7777-7777-777777777777';
  await f.admin("INSERT INTO transactions(id,organization_id,type,status,account_id,amount_paisa,business_date,account_posted,note,idempotency_key) VALUES($1,$2,'income','voided',$3,20000,'2026-12-01',false,'Previously voided source','voided-key')", [voided, ORG, CASH]);
  await f.admin("INSERT INTO transaction_drafts(id,organization_id,type,amount_paisa,business_date,idempotency_key,raw_text) VALUES($1,$3,'income',10000,'2026-12-01','unposted-key','Preserved unposted draft'),($2,$3,'income',20000,'2026-12-01','voided-key','Preserved historical void draft')", [unposted, linked, ORG]);
  const data = await payload();
  await migrate(data);
  const book = await f.read();
  expect(book.journals).toHaveLength(1);
  expect(book.sourceDrafts).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: unposted, amount: 10000, status: 'unposted-review', pendingReview: true }),
    expect.objectContaining({ id: linked, amount: 20000, status: 'linked-voided', pendingReview: false, linkedSourceId: voided }),
  ]));
  expect(JSON.parse(book.importArchives[0].rows[0].json).drafts).toHaveLength(2);
  expect((await f.admin("SELECT detail FROM accounting_audit WHERE book_id=$1 AND action='LEGACY_CUTOVER'", [f.bookId]))[0].detail).toMatchObject({ sourceDraftCount: 2, unpostedDraftCount: 1, linkedVoidedDraftCount: 1 });
  expect((await f.admin('SELECT balance_paisa FROM payment_accounts WHERE id=$1', [CASH]))[0].balance_paisa).toBe(10000);
  await expect(f.admin('UPDATE transaction_drafts SET amount_paisa=1 WHERE id=$1', [unposted])).rejects.toThrow(/read-only/);
});

it('rejects a changed or unarchived draft set and leaves the legacy ledger writable', async () => {
  const data = await payload();
  await f.admin("INSERT INTO transaction_drafts(id,organization_id,type,amount_paisa,business_date,idempotency_key,raw_text) VALUES(gen_random_uuid(),$1,'income',10000,'2026-12-01','new-unposted','New unposted draft')", [ORG]);
  await expect(migrate(data)).rejects.toThrow(/source changed.*drafts/);
  expect((await f.read()).journals).toHaveLength(0);
  await f.admin("UPDATE transaction_drafts SET raw_text='Still editable before migration' WHERE organization_id=$1", [ORG]);
});

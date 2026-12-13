import { verifyDoubleEntry } from './verify_double_entry.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const status = JSON.parse(readFileSync(0, 'utf8'));
const apiUrl = status.API_URL ?? status.API?.PROJECT_URL;
const publicKey = status.PUBLISHABLE_KEY ?? status.ANON_KEY;
assert.equal(new URL(apiUrl).hostname, '127.0.0.1');
assert.ok(publicKey, 'The isolated Supabase API must provide a public key');

function expectData({ data, error }) {
  assert.equal(error, null, error?.message);
  return data;
}

function createTestClient() {
  return createClient(apiUrl, publicKey, { auth: { autoRefreshToken: false, persistSession: false } });
}

async function signInOwner(name) {
  const client = createTestClient();
  const credentials = { email: `${name}.${randomUUID()}@example.com`, password: `Aa5!${randomUUID()}` };
  expectData(await client.auth.signUp({ ...credentials, options: { data: { shop_name: name } } }));
  expectData(await client.auth.signOut());
  const { user, session } = expectData(await client.auth.signInWithPassword(credentials));
  assert.ok(session?.access_token);
  const profile = expectData(await client.from('profiles').select('organization_id,role').eq('id', user.id).single());
  assert.equal(profile.role, 'OWNER');
  assert.ok(profile.organization_id);
  return { client, userId: user.id, shop: profile.organization_id };
}

const { client, shop, userId } = await signInOwner('inventory-ci');
const other = await signInOwner('isolated-shop-ci');
assert.notEqual(other.shop, shop);

const account = expectData(await client.from('payment_accounts').select('id').eq('organization_id', shop).eq('is_default', true).single()).id;
const item = randomUUID();
const service = randomUUID();
const customer = randomUUID();
const vendor = randomUUID();
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
const rpc = async (name, fields) => expectData(await client.rpc(name, { target_shop: shop, ...fields }));

const draft = expectData(await client.from('transaction_drafts').insert({
  organization_id: shop, type: 'income', amount_paisa: 1000, business_date: day,
  raw_text: 'Counter service', note: 'Counter service', created_by: userId,
  created_by_name: 'Inventory CI', idempotency_key: randomUUID(),
}).select('id').single());
expectData(await client.rpc('post_transaction_draft', { draft_id: draft.id, selected_account_id: account }));

function saveItem(id, kind, name, recipe = []) {
  return rpc('save_inventory_item', { item_key: id, item_kind: kind, item_name: name, item_unit: 'unit', recipe });
}

function postDocument(kind, lines, fields = {}) {
  return rpc('record_inventory_document', {
    document_key: randomUUID(), payload: { kind, business_date: day, lines, ...fields },
  });
}

function line(item_id, quantity, unit_price_paisa) {
  return { item_id, quantity, unit_price_paisa };
}

async function stock(quantity, value) {
  const row = expectData(await client.from('inventory_items').select('quantity,value_paisa').eq('id', item).single());
  assert.equal(Number(row.quantity), quantity);
  assert.equal(row.value_paisa, value);
}

async function documentAmounts(id, expected) {
  const row = expectData(await client.from('inventory_document_balances').select('paid_paisa,due_paisa,cogs_paisa').eq('id', id).single());
  assert.deepEqual(row, expected);
}

await saveItem(item, 'stock', 'Paper');
await saveItem(service, 'service', 'Printing', [{ item_id: item, quantity: '1.5' }]);
await rpc('save_inventory_party', { party_key: customer, party_kind: 'customer', party_name: 'Sample customer' });
await rpc('save_inventory_party', { party_key: vendor, party_kind: 'vendor', party_name: 'Sample vendor' });
await postDocument('opening', [line(item, '10', 100)]);
const bill = await postDocument('purchase', [line(item, '10', 200)], { party_id: vendor, paid_paisa: 500, account_id: account });
const sale = await postDocument('sale', [line(item, '2', 300), line(service, '4', 400)], { party_id: customer });
await stock(12, 1800);
const history = expectData(await client.from('inventory_movements')
  .select('id,quantity_change::text,value_change_paisa,reverses_movement_id,inventory_lines(inventory_documents(business_date,document_number)),inventory_document_reversals(business_date)')
  .eq('organization_id', shop).eq('item_id', item));
assert.equal(history.length, 4);
assert(history.every(row => row.inventory_lines?.inventory_documents?.business_date === day));
assert.deepEqual(history.map(row => Number(row.quantity_change)).sort((a, b) => a - b), [-6, -2, 10, 10]);
await documentAmounts(bill, { paid_paisa: 500, due_paisa: 1500, cogs_paisa: 0 });
await documentAmounts(sale, { paid_paisa: 0, due_paisa: 2200, cogs_paisa: 1200 });

const receipt = {
  payment_key: randomUUID(), target_document: sale, target_account: account, paid_on: day, paid_amount: 700,
};
assert.equal(await rpc('record_inventory_payment', receipt), receipt.payment_key);
assert.equal(await rpc('record_inventory_payment', receipt), receipt.payment_key);
await documentAmounts(sale, { paid_paisa: 700, due_paisa: 1500, cogs_paisa: 1200 });

const funds = expectData(await client.from('payment_accounts').select('balance_paisa').eq('id', account).single());
const movements = expectData(await client.from('account_ledger_entries').select('amount_paisa').eq('account_id', account));
assert.deepEqual(movements.map(row => row.amount_paisa).sort((a, b) => a - b), [-500, 700, 1000]);
assert.equal(funds.balance_paisa, 1200);
assert.equal(funds.balance_paisa, movements.reduce((total, row) => total + row.amount_paisa, 0));

assert.deepEqual(expectData(await other.client.from('inventory_items').select('id').eq('id', item)), []);
assert.deepEqual(expectData(await other.client.from('inventory_document_balances').select('id').eq('id', sale)), []);
const denied = await other.client.rpc('record_inventory_payment', { target_shop: shop, ...receipt });
assert.equal(denied.error?.code, '42501');

console.log('Verified real sign-in, shop isolation, Cash Book posting, stock costing, partial payments and balance reconciliation.');

const isolatedDir = process.env.SHOP_PRO_ISOLATED_DB_DIR;
assert.ok(isolatedDir && existsSync(join(isolatedDir, 'supabase', 'config.toml')));
const migrations = readdirSync('supabase/migrations')
  .filter(name => /_(account_codes|party_credit_(books|workflows)|accounting_(journal|reads|stock_use|subledgers))\.sql$/.test(name))
  .sort();
assert.equal(migrations.length, 7);
const snapshotTables = [
  'account_ledger_entries', 'payment_accounts', 'inventory_documents', 'inventory_lines',
  'inventory_movements', 'inventory_payments', 'inventory_document_balances',
  'inventory_document_reversals', 'transactions',
];
async function snapshot() {
  const result = {};
  for (const table of snapshotTables) {
    const fields = {
      inventory_document_balances: 'id,document_number,kind,paid_paisa,due_paisa,cogs_paisa,payment_revision,reversal_id',
      account_ledger_entries: 'id,organization_id,account_id,transaction_id,transfer_id,inventory_payment_id,entry_type,amount_paisa,balance_after_paisa,business_date,created_by,created_at',
    };
    const columns = fields[table] ?? '*';
    result[table] = expectData(await client.from(table).select(columns).eq('organization_id', shop).order('id'));
  }
  result.contacts = expectData(await client.from('inventory_parties')
    .select('id,kind,name').eq('organization_id', shop).order('id'));
  return result;
}

const before = await snapshot();
for (const name of migrations) {
  copyFileSync(join('supabase/migrations', name), join(isolatedDir, 'supabase/migrations', name));
}
execFileSync(realpathSync('node_modules/.bin/supabase'), ['--workdir', isolatedDir, 'migration', 'up', '--local'], { stdio: 'inherit' });
const read = async fields => expectData(await client.rpc('party_read', { p_org: shop, p_query: fields }));
for (let retry = 0; retry < 15; retry++) {
  const result = await client.rpc('party_read', { p_org: shop, p_query: {} });
  if (result.error?.code !== 'PGRST202') { expectData(result); break; }
  await new Promise(resolve => setTimeout(resolve, 1000));
}
assert.deepEqual(await snapshot(), before);
console.log('Verified unchanged legacy contact IDs, documents, stock movements, payments, Cash Book and account ledger after the migration.');

const send = (action, fields, operation = randomUUID(), actor = client) => actor.rpc('party_write', {
  p_org: shop, p_operation: operation, p_action: action, p_data: fields,
});
const write = async (...args) => expectData(await send(...args));
const currentBalance = async () => expectData(await client.from('payment_accounts')
  .select('balance_paisa').eq('id', account).single()).balance_paisa;
const statement = partyId => read({ partyId });

assert.equal((await statement(customer)).summary.dueMinor, '1500');
assert.equal((await statement(vendor)).summary.dueMinor, '1500');
assert.equal((await statement(customer)).payments[0].id, receipt.payment_key);
assert.equal((await statement(customer)).documents[0].id, sale);
const initialOutstanding = await read({ obligations: true });
assert.deepEqual(initialOutstanding, { receivables: { amount: '1500', count: 1 }, payables: { amount: '1500', count: 1 } });
assert.equal((await other.client.rpc('party_read', { p_org: shop, p_query: {} })).error?.message, 'Active owner or manager access required');
assert.equal((await send('PAYMENT', { partyId: customer }, randomUUID(), other.client)).error?.code, '42501');
assert.equal((await client.from('party_payments').select('id')).error?.code, '42501');

const customerFunds = await currentBalance();
const advanceInput = { partyId: customer, amountMinor: '1200', date: day, accountId: account, reference: 'Advance receipt' };
const advanceRequest = randomUUID();
const advance = await write('PAYMENT', advanceInput, advanceRequest);
assert.deepEqual(await write('PAYMENT', advanceInput, advanceRequest), advance);
assert.ok((await send('PAYMENT', { ...advanceInput, amountMinor: '1201' }, advanceRequest)).error);
assert.equal(advance.advanceMinor, '1200');
assert.equal(await currentBalance(), customerFunds + 1200);
const payment = (await statement(customer)).payments.find(row => row.reference === 'Advance receipt').id;

await write('ALLOCATE', { partyId: customer, paymentId: payment, documentId: sale, amountMinor: '900' });
assert.equal((await statement(customer)).summary.advanceMinor, '300');
assert.equal(await currentBalance(), customerFunds + 1200);
await documentAmounts(sale, { paid_paisa: 700, due_paisa: 600, cogs_paisa: 1200 });
const excess = await client.rpc('record_inventory_payment', { target_shop: shop, ...receipt, payment_key: randomUUID(), paid_amount: 601 });
assert.match(excess.error?.message, /outstanding balance/);
const reverse = await client.rpc('reverse_inventory_document', {
  target_shop: shop, reversal_key: randomUUID(), target_document: sale, reason: 'Fixture', expected_payment_revision: 1,
});
assert.match(reverse.error?.message, /Unapply/);

await write('UNALLOCATE', { partyId: customer, id: sale, reason: 'Wrong document' });
assert.equal((await statement(customer)).summary.advanceMinor, '1200');
await documentAmounts(sale, { paid_paisa: 700, due_paisa: 1500, cogs_paisa: 1200 });
await write('VOID_PAYMENT', { partyId: customer, id: payment, reason: 'Wrong receipt' });
assert.equal(await currentBalance(), customerFunds);

const billFunds = await currentBalance();
await write('PAYMENT', { partyId: vendor, amountMinor: '1600', date: day, accountId: account, documentId: bill, reference: 'Settlement' });
assert.equal(await currentBalance(), billFunds - 1600);
assert.equal((await statement(vendor)).summary.advanceMinor, '100');
await documentAmounts(bill, { paid_paisa: 500, due_paisa: 0, cogs_paisa: 0 });
await stock(12, 1800);

const newContact = await write('CREATE', {
  kind: 'CUSTOMER', name: 'Fixture credit customer', phone: '0300 1234567', date: day,
  openingMinor: '700', openingDirection: 'ADVANCE',
});
assert.equal((await statement(newContact.id)).summary.advanceMinor, '700');
const saleCredit = await write('DOCUMENT', { partyId: newContact.id, amountMinor: '500', date: day, dueDate: day, reference: 'Credit sale' });
assert.equal(saleCredit.dueMinor, '500');
assert.equal(await currentBalance(), billFunds - 1600);
const creditState = await statement(newContact.id);
await write('ALLOCATE', { partyId: newContact.id, paymentId: creditState.payments[0].id, documentId: creditState.documents[0].id, amountMinor: '500' });
assert.equal((await statement(newContact.id)).summary.advanceMinor, '200');
assert.equal((await statement(newContact.id)).summary.dueMinor, '0');
const finalAccountRows = expectData(await client.from('account_ledger_entries').select('amount_paisa').eq('account_id', account));
assert.equal(await currentBalance(), finalAccountRows.reduce((total, row) => total + row.amount_paisa, 0));
console.log('Verified credit sale, supplier overpayment, opening advance, allocation and unapplication, reversal, idempotency, tenant boundaries and exact cash reconciliation.');

await verifyDoubleEntry({
  client, outsider: other.client, shop, userId, account, item, sale, bill, receipt, payment, day,
  customer, vendor, newCustomer: newContact.id,
});

// Exercise the independent book through real Auth/PostgREST/PG17 transactions.
// Its deferred validator must succeed at COMMIT without giving clients table SELECT.
const accountingMigrations = readdirSync('supabase/migrations').filter(name =>
  /_accounting_(foundation|api|legacy_cutover|source_draft_preservation|deferred_validation_privileges)\.sql$/.test(name)).sort();
assert.equal(accountingMigrations.length, 5, 'Apply the complete independent accounting migration sequence');
const legacyBeforeAccounting = await snapshot();
for (const name of accountingMigrations) {
  copyFileSync(join('supabase/migrations', name), join(isolatedDir, 'supabase/migrations', name));
}
execFileSync(realpathSync('node_modules/.bin/supabase'), ['--workdir', isolatedDir, 'migration', 'up', '--local'], { stdio: 'inherit' });
const chart = [
  { id: 'ci-assets', code: '1000', name: 'Assets', type: 'asset', posting: false, active: true, cash: false },
  { id: 'ci-cash', code: '1100', name: 'Cash', type: 'asset', parentId: 'ci-assets', posting: true, active: true, cash: true },
  { id: 'ci-income', code: '4000', name: 'Income', type: 'income', posting: false, active: true, cash: false },
  { id: 'ci-service', code: '4100', name: 'Service income', type: 'income', parentId: 'ci-income', posting: true, active: true, cash: false, cashFlowCategory: 'operating' },
];
let book;
for (let retry = 0; retry < 20; retry++) {
  const response = await client.rpc('accounting_bootstrap', {
    p_name: 'Independent accounting CI', p_currency: 'PKR', p_fiscal_start_month: 7, p_accounts: chart,
  });
  if (response.error?.code !== 'PGRST202') { book = expectData(response); break; }
  await new Promise(resolve => setTimeout(resolve, 1000));
}
assert.ok(book?.bookId, 'PostgREST must expose the new accounting API after schema reload');
assert.equal(book.revision, 0);
const readBook = () => client.rpc('accounting_read', { p_book_id: book.bookId });
assert.deepEqual(expectData(await readBook()).journals, []);
const postedJournal = {
  id: randomUUID(), date: day, reference: `API-CI-${randomUUID()}`, memo: 'Synthetic exact-minor-unit cash sale',
  status: 'posted', createdAt: new Date().toISOString(), lines: [
    { id: randomUUID(), accountId: 'ci-cash', debit: 12345, credit: 0 },
    { id: randomUUID(), accountId: 'ci-service', debit: 0, credit: 12345 },
  ],
};
const posting = { p_book_id: book.bookId, p_operation: randomUUID(), p_expected_revision: 0, p_action: 'POST', p_data: { journal: postedJournal } };
const confirmation = expectData(await client.rpc('accounting_write', posting));
assert.equal(confirmation.revision, 1, 'A successful HTTP response must include the committed posting');
assert.deepEqual(expectData(await client.rpc('accounting_write', posting)), confirmation);
const postedBook = expectData(await readBook());
assert.equal(postedBook.revision, 1);
assert.equal(postedBook.journals.length, 1, 'Idempotent retries must not duplicate journals');
assert.equal(postedBook.counts.lines, 2);
assert.equal(postedBook.journals[0].id, postedJournal.id);
assert.deepEqual(postedBook.journals[0].lines.map(row => [row.accountId, row.debit, row.credit]), [['ci-cash', 12345, 0], ['ci-service', 0, 12345]]);
assert.equal((await other.client.rpc('accounting_read', { p_book_id: book.bookId })).error?.code, '42501');
assert.equal((await other.client.rpc('accounting_write', posting)).error?.code, '42501');
assert.equal((await client.from('accounting_lines').select('id')).error?.code, '42501');
assert.equal((await createTestClient().rpc('accounting_read', { p_book_id: book.bookId })).error?.code, '42501');
assert.deepEqual(await snapshot(), legacyBeforeAccounting);
console.log('Verified independent accounting through real PostgreSQL17/PostgREST commit, exact two-line journal, idempotent retry, owner isolation, private tables and unchanged legacy records.');

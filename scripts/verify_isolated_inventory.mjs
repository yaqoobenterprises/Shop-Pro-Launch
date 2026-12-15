import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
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
  assert.deepEqual(expectData(await client.rpc('cashbook_workspace')), [{
    organization_id: profile.organization_id, organization_role: 'OWNER',
  }]);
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
// Catalog reads need the same exact-count contract as detail history. Exercise
// every selected shape against PostgREST rather than relying on mocked builders.
for (const [table, columns, expected] of [
  ['inventory_items', 'id,kind,name,unit,quantity::text,value_paisa', 2],
  ['inventory_components', 'id,service_id,item_id,quantity::text', 1],
  ['inventory_parties', 'id,kind,name', 2],
]) {
  const catalog = await client.from(table).select(columns, { count: 'exact' }).eq('organization_id', shop).order('id').range(0, 499);
  assert.equal(expectData(catalog).length, expected);
  assert.equal(catalog.count, expected);
  const denied = await other.client.from(table).select(columns, { count: 'exact' }).eq('organization_id', shop);
  assert.deepEqual(expectData(denied), []);
  assert.equal(denied.count, 0);
}
const activeAccounts = await client.from('payment_accounts').select('id,name', { count: 'exact' })
  .eq('organization_id', shop).eq('is_active', true).order('id').range(0, 499);
assert.ok(expectData(activeAccounts).some(row => row.id === account));
assert.equal(activeAccounts.count, activeAccounts.data.length);
await postDocument('opening', [line(item, '10', 100)]);
const bill = await postDocument('purchase', [line(item, '10', 200)], { party_id: vendor, paid_paisa: 500, account_id: account });
const sale = await postDocument('sale', [line(item, '2', 300), line(service, '4', 400)], { party_id: customer });
await stock(12, 1800);
await documentAmounts(bill, { paid_paisa: 500, due_paisa: 1500, cogs_paisa: 0 });
await documentAmounts(sale, { paid_paisa: 0, due_paisa: 2200, cogs_paisa: 1200 });

const receipt = {
  payment_key: randomUUID(), target_document: sale, target_account: account, paid_on: day, paid_amount: 700,
};
assert.equal(await rpc('record_inventory_payment', receipt), receipt.payment_key);
assert.equal(await rpc('record_inventory_payment', receipt), receipt.payment_key);
await documentAmounts(sale, { paid_paisa: 700, due_paisa: 1500, cogs_paisa: 1200 });

// Match the application's document-scoped embedded query, including exact counts.
const detailMovements = await client.from('inventory_movements')
  .select('id,line_id,item_id,quantity_change::text,value_change_paisa,reverses_movement_id,inventory_lines!inner(document_id)', { count: 'exact' })
  .eq('organization_id', shop).eq('inventory_lines.document_id', sale).order('id').range(0,499);
assert.equal(expectData(detailMovements).length, 2);
assert.equal(detailMovements.count, 2);
const privateDetail = await other.client.from('inventory_movements')
  .select('id,inventory_lines!inner(document_id)', { count: 'exact' }).eq('inventory_lines.document_id',sale);
assert.deepEqual(expectData(privateDetail), []);
assert.equal(privateDetail.count, 0);

const funds = expectData(await client.from('payment_accounts').select('balance_paisa').eq('id', account).single());
const movements = expectData(await client.from('account_ledger_entries').select('amount_paisa').eq('account_id', account));
assert.deepEqual(movements.map(row => row.amount_paisa).sort((a, b) => a - b), [-500, 700, 1000]);
assert.equal(funds.balance_paisa, 1200);
assert.equal(funds.balance_paisa, movements.reduce((total, row) => total + row.amount_paisa, 0));

assert.deepEqual(expectData(await other.client.from('inventory_items').select('id').eq('id', item)), []);
assert.deepEqual(expectData(await other.client.from('inventory_document_balances').select('id').eq('id', sale)), []);
const denied = await other.client.rpc('record_inventory_payment', { target_shop: shop, ...receipt });
assert.equal(denied.error?.code, '42501');

const filters = { startDate: day, endDate: day, status: 'active' };
const initial = expectData(await client.rpc('cashbook_read_report', { p_filters: filters }));
const batch = expectData(await client.rpc('prepare_paper_register', {
  p_account: account, p_rows: [{ date: day, type: 'expense', amountPaisa: 199, description: 'Synthetic supplies' }],
}));
const commit = () => client.rpc('commit_paper_register', { p_batch: batch.id, p_expected: 0 });
assert.equal(expectData(await commit()).posted, 1);
assert.equal(expectData(await commit()).posted, 1);
assert.equal((await client.rpc('cashbook_read_page',{ p_filters: filters, p_revision: initial.revision })).error?.code, 'PT409');
const report = expectData(await client.rpc('cashbook_read_report',{ p_filters: filters }));
assert.equal(report.organizationId, shop);
assert.equal(report.report.totals.net_profit_paisa, 801);
const statement = expectData(await client.rpc('cashbook_account_statement',{ p_account: account, p_revision: report.revision }));
assert.equal(statement.balancePaisa, 1001);
assert.equal(statement.movementTotal, '1001');

const beforeEnrollment = expectData(await other.client.auth.getSession()).session;
assert.ok(beforeEnrollment?.access_token);
const factor = expectData(await other.client.auth.mfa.enroll({ factorType: 'totp' }));
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const bytes = [];
let remainder = 0, bits = 0;
for (const character of factor.totp.secret.toUpperCase().replace(/=+$/, '')) {
  remainder = (remainder << 5) | alphabet.indexOf(character);
  bits += 5;
  if (bits >= 8) { bytes.push((remainder >>> (bits - 8)) & 255); bits -= 8; }
}
const step = Buffer.alloc(8);
step.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
const signature = createHmac('sha1',Buffer.from(bytes)).update(step).digest();
const offset = signature.at(-1) & 15;
const code = ((signature.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).toString().padStart(6,'0');
expectData(await other.client.auth.mfa.challengeAndVerify({ factorId: factor.id, code }));
assert.equal(expectData(await other.client.auth.mfa.getAuthenticatorAssuranceLevel()).currentLevel,'aal2');
assert.equal(expectData(await other.client.rpc('cashbook_workspace'))[0].organization_id, other.shop);
const unverified = await fetch(apiUrl + '/rest/v1/rpc/cashbook_workspace', {
  method: 'POST', headers: { apikey: publicKey, Authorization: 'Bearer ' + beforeEnrollment.access_token,
    'Content-Type': 'application/json' }, body: '{}',
});
assert.equal(unverified.status, 200);
assert.deepEqual(await unverified.json(), []);

console.log('Verified sign-in, enrolled MFA, shop isolation, Cash Book posting, stock costing, settlements, paper-register retry and statement reconciliation.');

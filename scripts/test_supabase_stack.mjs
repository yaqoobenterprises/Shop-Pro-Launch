import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { createHmac, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

// Never read .env files or fall back to the linked/hosted project.
assert.equal(process.env.SHOP_PRO_ISOLATED_TESTS, '1', 'This test only runs on an explicitly isolated stack.');
const status = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const apiUrl = status.API_URL || status.api_url;
assert(['localhost', '127.0.0.1'].includes(new URL(apiUrl).hostname), 'Refusing a non-local Supabase endpoint.');
const key = status.ANON_KEY || status.anon_key;
const admin = createClient(apiUrl, status.SERVICE_ROLE_KEY || status.service_role_key, { auth: { persistSession: false, autoRefreshToken: false } });
const client = () => createClient(apiUrl, key, { auth: { persistSession: false, autoRefreshToken: false } });
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const shop = randomUUID(), otherShop = randomUUID();
const password = `Synthetic-${randomUUID()}!`;
async function ok(response) { const { data, error } = await response; if (error) throw new Error(error.message); return data; }
async function deny(response, pattern) { const { error } = await response; assert(error, 'Expected request to be denied.'); if (pattern) assert.match(error.message, pattern); }
await ok(admin.from('organizations').insert([{ id: shop, name: 'Synthetic Yaqoob shop', owner_name: 'Test owner' }, { id: otherShop, name: 'Other synthetic shop', owner_name: 'Other owner' }]));
async function user(role, organizationId = shop) {
  const email = `isolated-${randomUUID()}@example.invalid`;
  const { user } = await ok(admin.auth.admin.createUser({ email, password, email_confirm: true }));
  await ok(admin.from('organization_members').insert({ organization_id: organizationId, user_id: user.id, role, is_active: true }));
  await ok(admin.from('profiles').insert({ id: user.id, organization_id: organizationId, email, full_name: `Synthetic ${role}`, role, is_active: true }));
  const connection = client(); await ok(connection.auth.signInWithPassword({ email, password }));
  return { connection, id: user.id, email };
}
function totp(secret) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = '';
  for (const character of secret.replaceAll('=', '').toUpperCase()) bits += alphabet.indexOf(character).toString(2).padStart(5, '0');
  const bytes = Buffer.from((bits.match(/.{8}/g) || []).map(byte => parseInt(byte, 2)));
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const hash = createHmac('sha1', bytes).update(counter).digest(), offset = hash.at(-1) & 15;
  return ((hash.readUInt32BE(offset) & 0x7fffffff) % 1000000).toString().padStart(6, '0');
}
const owner = await user('OWNER'), cashier = await user('CASHIER'), outsider = await user('OWNER', otherShop);
const rpc = (connection, name, args = {}) => connection.rpc(name, { p_org: shop, ...args });
await deny(client().auth.signUp({ email: `uninvited-${randomUUID()}@example.invalid`, password }), /disabled|not allowed/i);
await deny(rpc(owner.connection, 'finance_initialize', { p_cutover: today, p_fiscal_month: 7 }), /MFA|verified/);
const factor = await ok(owner.connection.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Isolated test MFA' }));
const challenge = await ok(owner.connection.auth.mfa.challenge({ factorId: factor.id }));
await ok(owner.connection.auth.mfa.verify({ factorId: factor.id, challengeId: challenge.id, code: totp(factor.totp.secret) }));
await ok(rpc(owner.connection, 'finance_initialize', { p_cutover: today, p_fiscal_month: 7 }));
const records = (kind, data) => ok(rpc(owner.connection, 'finance_save_record', { p_kind: kind, p_id: null, p_version: null, p_data: data }));
const vendor = await records('PARTY', { name: 'Synthetic vendor', supplier: true });
const buyer = await records('PARTY', { name: 'Synthetic customer', customer: true });
const item = await records('ITEM', { name: 'Synthetic stationery', kind: 'GOODS' });
const service = await records('ITEM', { name: 'Synthetic copy service', kind: 'SERVICE', priceMinor: '1000' });
const accounts = (await ok(rpc(owner.connection, 'finance_workspace', { p_section: 'ACCOUNTS', p_query: {} }))).rows;
const account = code => accounts.find(a => a.code === code).id;
const post = (connection, name, kind, payload, operation = randomUUID()) => rpc(connection, name, { p_kind: kind, p_operation: operation, p_payload: { businessDate: today, ...payload } });
await ok(post(owner.connection, 'finance_post_control', 'OPENING', { verified: true, legacyReviewed: true, journal: [{ accountId: account('1000'), amountMinor: '100000' }, { accountId: account('3000'), amountMinor: '-100000' }] }));
await deny(cashier.connection.from('finance_items').select('*'), /permission|denied/);
await deny(rpc(outsider.connection, 'finance_workspace', { p_section: 'STATUS', p_query: {} }), /membership/);
await ok(post(owner.connection, 'finance_post_trade', 'PURCHASE', { partyId: vendor.id, lines: [{ itemId: item.id, quantity: '10', rateMinor: '100' }] }));
// Separate HTTP requests use separate Postgres transactions: exactly one can sell six of ten units.
const sell = () => post(cashier.connection, 'finance_post_trade', 'SALE', { lines: [{ itemId: item.id, quantity: '6', rateMinor: '500' }], payments: [{ accountId: account('1000'), amountMinor: '3000' }] });
const concurrent = await Promise.all([sell(), sell()]);
assert.equal(concurrent.filter(r => !r.error).length, 1); assert.equal(concurrent.filter(r => /Insufficient stock/.test(r.error?.message || '')).length, 1);
const stock = (await ok(rpc(owner.connection, 'finance_workspace', { p_section: 'ITEMS', p_query: {} }))).rows.find(i => i.id === item.id);
assert.equal(stock.quantity, '4.000000'); assert.equal(stock.valueMinor, '400');
const privateStock = (await ok(rpc(cashier.connection, 'finance_workspace', { p_section: 'ITEMS', p_query: {} }))).rows[0];
assert.equal('valueMinor' in privateStock, false);
const operation = randomUUID(), intent = { partyId: buyer.id, lines: [{ itemId: service.id, quantity: '1', rateMinor: '1000' }] };
const receipt = await ok(post(cashier.connection, 'finance_post_trade', 'SALE', intent, operation));
assert.deepEqual(await ok(post(cashier.connection, 'finance_post_trade', 'SALE', intent, operation)), receipt);
await deny(post(cashier.connection, 'finance_post_trade', 'SALE', { ...intent, note: 'Changed intent' }, operation), /different intent/);
await ok(post(cashier.connection, 'finance_post_payment', 'RECEIPT', { partyId: buyer.id, amountMinor: '1500', payments: [{ accountId: account('1000'), amountMinor: '1500' }], allocations: [{ invoiceId: receipt.id, amountMinor: '1000' }] }));
await ok(post(cashier.connection, 'finance_post_trade', 'SALE', { partyId: buyer.id, lines: [{ itemId: service.id, quantity: '1', rateMinor: '500' }], applyAdvanceMinor: '500' }));
const report = await ok(rpc(owner.connection, 'finance_report', { p_from: today, p_to: today }));
assert.deepEqual(report.reconciliation, { inventoryDifferenceMinor: '0', receivablesDifferenceMinor: '0', payablesDifferenceMinor: '0' });
assert.equal(report.profitMinor, '3900');
const assistantContext = await ok(owner.connection.rpc('finance_ai_context', { p_periods: [{ from: today, to: today }] }));
assert.equal(assistantContext.source, 'SERVER_DATABASE'); assert.equal(assistantContext.periods[0].totals.profitMinor, '3900');
assert.equal(JSON.stringify(assistantContext).includes('Synthetic customer'), false);
await deny(cashier.connection.rpc('finance_ai_context', { p_periods: [] }), /permission/);
await ok(owner.connection.rpc('finance_ai_reserve', { p_units: 1000 }));
const invitationId = randomUUID(), staffEmail = `invited-${randomUUID()}@example.invalid`;
await ok(owner.connection.rpc('finance_staff_prepare', { p_request: invitationId, p_email: staffEmail, p_name: 'Invited synthetic staff', p_role: 'CASHIER' }));
const invitation = await ok(admin.auth.admin.generateLink({ type: 'invite', email: staffEmail, options: { redirectTo: 'http://127.0.0.1:3000/signin' } }));
assert.equal(new URL(invitation.properties.action_link).searchParams.get('redirect_to'), 'http://127.0.0.1:3000/signin');
await ok(owner.connection.rpc('finance_staff_finish', { p_request: invitationId, p_user: invitation.user.id }));
const staffList = await ok(owner.connection.rpc('finance_staff_list'));
const invited = staffList.rows.find(person => person.userId === invitation.user.id);
assert.equal(invited.role, 'CASHIER'); assert.equal(invited.active, true);
await ok(owner.connection.rpc('finance_staff_access', { p_user: invited.userId, p_role: 'MANAGER', p_active: true, p_version: invited.version, p_reason: 'Synthetic supplier responsibility' }));
await deny(owner.connection.rpc('finance_staff_access', { p_user: invited.userId, p_role: 'CASHIER', p_active: false, p_version: invited.version, p_reason: 'Stale edit' }), /reload/);
const ownerAccess = staffList.rows.find(person => person.userId === owner.id);
await deny(owner.connection.rpc('finance_staff_access', { p_user: owner.id, p_role: 'CASHIER', p_active: true, p_version: ownerAccess.version, p_reason: 'Must keep the last owner' }), /at least one/);
await ok(admin.from('organization_members').update({ is_active: false }).eq('user_id', cashier.id).eq('organization_id', shop));
await deny(rpc(cashier.connection, 'finance_workspace', { p_section: 'STATUS', p_query: {} }), /membership/);
const staleToken = (await owner.connection.auth.getSession()).data.session.access_token;
await ok(owner.connection.auth.signOut({ scope: 'global' }));
const revoked = await fetch(`${apiUrl}/rest/v1/rpc/finance_workspace`, { method: 'POST', headers: { apikey: key, Authorization: `Bearer ${staleToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_org: shop, p_section: 'STATUS', p_query: {} }) });
assert.equal(revoked.ok, false); assert.match((await revoked.json()).message, /expired or revoked/);
if (process.env.SHOP_PRO_RESTORE_FIXTURE_FILE) await writeFile(process.env.SHOP_PRO_RESTORE_FIXTURE_FILE, JSON.stringify({ shop, today, email: owner.email, password, factorId: factor.id, secret: factor.totp.secret, expectedProfitMinor: '3900' }), { mode: 0o600 });
console.log('Isolated Auth + MFA + PostgREST verified: concurrent stock, receipts, allocations, reconciliation, AI scope/allowance, private invitations, access versions, last-owner protection, role removal and revoked sessions.');

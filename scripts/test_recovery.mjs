import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID, createHmac } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createClient } from '@supabase/supabase-js';
import { snapshotDatabase } from './snapshot_database.mjs';
import { databaseConfig, connect, inventory, financeChecks, pgTool, fileDigest, digest } from './recovery/database.mjs';
import { cloneService, proxy, stopClones } from './recovery/containers.mjs';
assert.equal(process.env.SHOP_PRO_ISOLATED_TESTS, '1');
const status = JSON.parse(await readFile(process.argv[2], 'utf8')), fixture = JSON.parse(await readFile(process.env.SHOP_PRO_RESTORE_FIXTURE_FILE, 'utf8'));
assert(['localhost', '127.0.0.1'].includes(new URL(status.API_URL).hostname));
const execute = promisify(execFile), nonce = randomUUID().slice(0, 8), directory = join('backups', `rehearsal-${nonce}`), database = `shop_pro_restore_${nonce}`;
const config = databaseConfig(status.DB_URL, true), container = 'supabase_db_shop-pro-isolated', created = [];
const key = status.SERVICE_ROLE_KEY, startedAt = Date.now();
const sourceAdmin = createClient(status.API_URL, key, { auth: { persistSession: false, autoRefreshToken: false } });
const checked = async result => { const { data, error } = await result; if (error) throw new Error(error.message); return data; };
const bucket = `recovery-proof-${nonce}`;
await checked(sourceAdmin.storage.createBucket(bucket, { public: false }));
await checked(sourceAdmin.storage.from(bucket).upload('synthetic/sample.txt', Buffer.from('Shop Pro isolated recovery proof'), { contentType: 'text/plain' }));
const source = await snapshotDatabase({ databaseUrl: status.DB_URL, apiUrl: status.API_URL, serviceKey: key, directory, isolated: true, container,
  recoveryConfig: { environment: 'ISOLATED_SYNTHETIC', source: 'Same-version Auth/PostgREST/Storage configuration cloned without source volumes' } });
// Prove encryption/decryption, not just ZIP or JSON validation.
const keyDirectory = join('backups', `separate-test-key-${nonce}`), restoredDirectory = join('backups', `restored-${nonce}`);
await mkdir(keyDirectory, { mode: 0o700 }); await mkdir(restoredDirectory, { mode: 0o700 });
const identity = join(keyDirectory, 'synthetic-only.key'), recipient = join(keyDirectory, 'synthetic-only.pub');
const packed = join('backups', `${nonce}.tar`), archive = `${packed}.age`, decrypted = join('backups', `${nonce}-decrypted.tar`);
await execute('age-keygen', ['-o', identity]);
const publicKey = (await execute('age-keygen', ['-y', identity])).stdout.trim(); await writeFile(recipient, publicKey);
await execute('tar', ['-C', directory, '-cf', packed, '.']);
await execute('age', ['-r', publicKey, '-o', archive, packed]);
await execute('age', ['-d', '-i', identity, '-o', decrypted, archive]);
assert.equal(await fileDigest(decrypted), await fileDigest(packed));
await execute('tar', ['-C', restoredDirectory, '-xf', decrypted]);
const restoredDump = join(restoredDirectory, 'database.dump');
assert.equal(await fileDigest(restoredDump), source.manifest.dumpSha256);
assert.deepEqual(JSON.parse(await readFile(join(restoredDirectory, 'manifest.json'), 'utf8')), JSON.parse(JSON.stringify(source.manifest)));
// Only the isolated Docker cluster may receive a restore; no hosted restore API exists here.
assert(/^shop_pro_restore_[a-f0-9]{8}$/.test(database));
const adminConfig = { ...config, user: 'supabase_admin' }, admin = await connect(adminConfig);
let gateway;
try {
  await admin.query(`CREATE DATABASE "${database}" TEMPLATE template0`);
  await pgTool('pg_restore', ['--exit-on-error', '--single-transaction', '--no-password'], { ...adminConfig, database }, { input: restoredDump, container });
  const restored = await connect({ ...adminConfig, database });
  try { assert.deepEqual(await inventory(restored), source.manifest.counts); assert.deepEqual(await financeChecks(restored), source.manifest.checks); }
  finally { await restored.end(); }
  const services = {};
  for (const [kind, original] of [['rest', 'supabase_rest_shop-pro-isolated'], ['auth', 'supabase_auth_shop-pro-isolated'], ['storage', 'supabase_storage_shop-pro-isolated']]) services[kind] = await cloneService(original, kind, database, directory, nonce, created);
  gateway = await proxy(services);
  const restoredAdmin = createClient(gateway.url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  // Starting the same service images may take a few seconds; retries do not mutate financial books.
  async function ready(operation) { let failure; for (let attempt = 0; attempt < 20; attempt++) { try { return await checked(operation()); } catch (error) { failure = error; await new Promise(resolve => setTimeout(resolve, 1000)); } } throw failure; }
  for (const object of source.manifest.storage.objects) {
    const bytes = await readFile(join(restoredDirectory, object.file)); assert.equal(digest(bytes), object.sha256);
    await ready(() => restoredAdmin.storage.from(object.bucket_id).upload(object.name, bytes, { upsert: true, contentType: object.metadata?.mimetype || 'application/octet-stream' }));
    const downloaded = await checked(restoredAdmin.storage.from(object.bucket_id).download(object.name));
    assert.equal(digest(Buffer.from(await downloaded.arrayBuffer())), object.sha256);
  }
  const user = createClient(gateway.url, status.ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  await ready(() => user.auth.signInWithPassword({ email: fixture.email, password: fixture.password }));
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = '';
  for (const character of fixture.secret.replaceAll('=', '').toUpperCase()) bits += alphabet.indexOf(character).toString(2).padStart(5, '0');
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const hash = createHmac('sha1', Buffer.from(bits.match(/.{8}/g).map(byte => parseInt(byte, 2)))).update(counter).digest(), offset = hash.at(-1) & 15;
  const code = ((hash.readUInt32BE(offset) & 0x7fffffff) % 1000000).toString().padStart(6, '0');
  const challenge = await checked(user.auth.mfa.challenge({ factorId: fixture.factorId }));
  await checked(user.auth.mfa.verify({ factorId: fixture.factorId, challengeId: challenge.id, code }));
  const accounts = await checked(user.from('payment_accounts').select('id,balance_paisa').eq('organization_id', fixture.shop));
  const expectedAccounts = source.manifest.checks.legacy.balances.filter(account => account.organization_id === fixture.shop);
  assert.deepEqual(accounts.map(account => ({ id: account.id, balance: String(account.balance_paisa) })).sort((a,b)=>a.id.localeCompare(b.id)),
    expectedAccounts.map(account => ({ id: account.id, balance: account.balance })).sort((a,b)=>a.id.localeCompare(b.id)));
  const inventoryPage = await checked(user.rpc('inventory_read', { p_org: fixture.shop, p_query: {} }));
  assert.equal(inventoryPage.hasMore, false);
  const expectedStock = source.manifest.checks.standardInventory.items.filter(item => item.organization_id === fixture.shop && item.active);
  assert.deepEqual(inventoryPage.rows.map(item => ({ id:item.id, quantity:item.quantity })).sort((a,b)=>a.id.localeCompare(b.id)),
    expectedStock.map(item => ({ id:item.id, quantity:item.quantity })).sort((a,b)=>a.id.localeCompare(b.id)));
  const requestId = randomUUID(), lease = await checked(user.rpc('ledger_mate_begin', { p_request:requestId,p_kind:'chat' }));
  assert.equal(lease.allowed,true);
  const snapshot = await checked(user.rpc('ledger_mate_snapshot', { p_request:requestId,p_periods:[{startDate:'2020-11-19',endDate:'2020-11-19'}] }));
  assert.equal(snapshot.periods[0].income_paisa,'10050');
  await checked(user.rpc('ledger_mate_finish',{p_request:requestId}));
  const denied = await user.from('inventory_items').select('*'); assert(denied.error, 'Restored inventory table ACL must still deny direct application reads.');
  await mkdir('backups', { recursive: true });
  await writeFile('backups/recovery-result.json', JSON.stringify({ result: 'PASSED_SYNTHETIC_REHEARSAL', elapsedSeconds: Math.ceil((Date.now() - startedAt) / 1000), sourceSnapshot: source.manifest.createdAt, checks: ['age encryption/decryption', 'all table counts', 'cashbook balances and stock history', 'separate restored database', 'separate Auth/PostgREST/Storage services', 'Storage file hashes', 'restored password and MFA sign-in', 'authorized cashbook AI snapshot', 'restored table ACL'] }, null, 2));
  console.log('Encrypted isolated recovery verified: counts, balances, files, Auth/MFA, API authorization and ACLs. Production RPO/RTO still require a production-derived isolated rehearsal.');
} finally { if (gateway) await gateway.close(); await stopClones(created); await admin.end(); }

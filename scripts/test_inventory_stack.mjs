import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { createHmac, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { verifyTradingDay } from './verify_trading_day.mjs';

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
await ok(admin.from('organizations').insert([{ id: shop, name: 'Synthetic Yaqoob shop', owner_name: 'Test owner', region_configured: true }, { id: otherShop, name: 'Other synthetic shop', owner_name: 'Other owner', region_configured: true }]));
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
const owner=await user('OWNER'),cashier=await user('CASHIER'),outsider=await user('OWNER',otherShop);
const factor=await ok(owner.connection.auth.mfa.enroll({factorType:'totp',friendlyName:'Inventory test MFA'}));
const challenge=await ok(owner.connection.auth.mfa.challenge({factorId:factor.id}));await ok(owner.connection.auth.mfa.verify({factorId:factor.id,challengeId:challenge.id,code:totp(factor.totp.secret)}));
const rpc=(connection,name,args={})=>connection.rpc(name,{p_org:shop,...args});
const write=(action,data,operation=randomUUID())=>ok(rpc(owner.connection,'inventory_write',{p_operation:operation,p_action:action,p_data:data}));
const legacyBefore=await ok(admin.from('transactions').select('id',{count:'exact'}).eq('organization_id',shop));
const item=await write('CREATE',{name:'Concurrent paper',sku:'PAPER',category:'PAPER',unit:'sheet',quantity:'10',minimum:'2',costMinor:'100',priceMinor:'200'});
const move=()=>rpc(owner.connection,'inventory_write',{p_operation:randomUUID(),p_action:'OUT',p_data:{id:item.id,quantity:'8',note:'Concurrency test'}});
const concurrent=await Promise.all([move(),move()]);assert.equal(concurrent.filter(result=>!result.error).length,1);assert.equal(concurrent.filter(result=>result.error).length,1);
const op=randomUUID(),data={id:item.id,quantity:'1',note:'Retry test'};const received=await write('IN',data,op);assert.deepEqual(await write('IN',data,op),received);
await deny(rpc(owner.connection,'inventory_write',{p_operation:op,p_action:'IN',p_data:{...data,quantity:'2'}}),/different details/);
await deny(rpc(owner.connection,'inventory_write',{p_operation:randomUUID(),p_action:'COUNT',p_data:{id:item.id,version:item.version,quantity:'9',note:'Stale count'}}),/changed/);
await deny(rpc(outsider.connection,'inventory_read',{p_query:{}}),/access/);
const cashierPage=await ok(rpc(cashier.connection,'inventory_read',{p_query:{}}));assert.equal(cashierPage.rows[0].costMinor,null);assert.equal(cashierPage.summary.valueMinor,null);
await deny(rpc(cashier.connection,'inventory_write',{p_operation:randomUUID(),p_action:'OUT',p_data:{id:item.id,quantity:'1',note:'Not allowed'}}),/owner or manager/);
await deny(cashier.connection.from('inventory_items').select('*'),/permission denied/);
const lower=client();await ok(lower.auth.signInWithPassword({email:owner.email,password}));await deny(rpc(lower,'inventory_read',{p_query:{}}),/access/);
await ok(admin.from('organization_members').update({is_active:false}).eq('user_id',cashier.id).eq('organization_id',shop));await deny(rpc(cashier.connection,'inventory_read',{p_query:{}}),/access/);
const stale=(await owner.connection.auth.getSession()).data.session.access_token;await ok(owner.connection.auth.signOut({scope:'global'}));
const response=await fetch(apiUrl+'/rest/v1/rpc/inventory_read',{method:'POST',headers:{apikey:key,Authorization:'Bearer '+stale,'Content-Type':'application/json'},body:JSON.stringify({p_org:shop,p_query:{}})});assert.equal(response.ok,false);
assert.deepEqual(await ok(admin.from('transactions').select('id',{count:'exact'}).eq('organization_id',shop)),legacyBefore);
if(process.env.SHOP_PRO_RESTORE_FIXTURE_FILE)await writeFile(process.env.SHOP_PRO_RESTORE_FIXTURE_FILE,JSON.stringify({shop,email:owner.email,password,secret:factor.totp.secret}),{mode:0o600});
console.log('Isolated inventory verified: real Auth/MFA, roles/tenants, revoked sessions, concurrent stock, exact retries, stale counts and unchanged cashbook.');

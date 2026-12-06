import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHmac, randomUUID } from 'node:crypto';
import pg from 'pg';
import { createClient } from '@supabase/supabase-js';
import handler from '../api/ai-chat.js';

assert.equal(process.env.SHOP_PRO_ISOLATED_TESTS, '1');
const status = JSON.parse(await readFile(process.argv[2], 'utf8'));
const fixture = JSON.parse(await readFile(process.env.SHOP_PRO_RESTORE_FIXTURE_FILE, 'utf8'));
const api = new URL(status.API_URL || status.api_url), database = new URL(status.DB_URL);
assert(['localhost', '127.0.0.1'].includes(api.hostname));
assert(['localhost', '127.0.0.1'].includes(database.hostname));
const key = status.ANON_KEY || status.anon_key;
const client = createClient(api.origin, key, { auth: { persistSession: false, autoRefreshToken: false } });
const admin = createClient(api.origin, status.SERVICE_ROLE_KEY || status.service_role_key, { auth: { persistSession: false, autoRefreshToken: false } });
const sql = new pg.Client({ connectionString: status.DB_URL });
await sql.connect();
const ok = async promise => { const { data, error } = await promise; if (error) throw new Error(error.message); return data; };
const originalFetch = globalThis.fetch;
let providerCalls = 0, providerRequest;
globalThis.fetch = async (input, options) => {
  const url = new URL(String(input));
  if (url.origin === 'https://api.groq.com') {
    providerCalls++;
    if (url.pathname.endsWith('/models')) return Response.json({ data: [{ id: 'openai/gpt-oss-20b', active: true }] });
    providerRequest = JSON.parse(options.body);
    return new Response('data: {"choices":[{"delta":{"content":"Verified isolated reply"}}]}\n\ndata: [DONE]\n\n');
  }
  assert.equal(url.origin, api.origin, 'Only the isolated Supabase API may be contacted.');
  return originalFetch(input, options);
};
process.env.SUPABASE_URL = api.origin;
process.env.SUPABASE_ANON_KEY = key;
process.env.GROQ_API_KEY = 'isolated-provider-stub';
delete process.env.GROQ_MODEL;

async function call(method, token, body) {
  const response = { statusCode: 0, headers: {}, headersSent: false, output: '',
    setHeader(name, value) { this.headers[name] = value; },
    write(value) { this.output += value; this.headersSent = true; },
    end(value = '') { this.output += value; this.headersSent = true; } };
  await handler({ method, headers: { authorization: `Bearer ${token}` }, body }, response);
  return response;
}
function totp(secret) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = '';
  for (const character of secret.replaceAll('=', '').toUpperCase()) bits += alphabet.indexOf(character).toString(2).padStart(5, '0');
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const hash = createHmac('sha1', Buffer.from((bits.match(/.{8}/g) || []).map(byte => parseInt(byte, 2)))).update(counter).digest();
  return ((hash.readUInt32BE(hash.at(-1) & 15) & 0x7fffffff) % 1000000).toString().padStart(6, '0');
}
try {
  const login = await ok(client.auth.signInWithPassword({ email: fixture.email, password: fixture.password }));
  assert.equal((await call('GET', login.session.access_token)).statusCode, 403);
  assert.equal(providerCalls, 0);
  const factors = await ok(client.auth.mfa.listFactors());
  const challenge = await ok(client.auth.mfa.challenge({ factorId: factors.totp[0].id }));
  await ok(client.auth.mfa.verify({ factorId: factors.totp[0].id, challengeId: challenge.id, code: totp(fixture.secret) }));
  const session = (await client.auth.getSession()).data.session, actor = session.user.id;
  const account = randomUUID(), category = randomUUID();
  await ok(admin.from('payment_accounts').insert({ id: account, organization_id: fixture.shop, name: 'AI verification cash', type: 'CASH', opening_balance: 200 }));
  await ok(admin.from('categories').insert({ id: category, organization_id: fixture.shop, name: 'AI receipt category', kind: 'income' }));
  await ok(client.from('transactions').insert({ organization_id: fixture.shop, account_id: account, category_id: category,
    type: 'income', amount_paisa: 10050, business_date: '2020-11-19', raw_text: 'Isolated cashbook receipt', note: 'Receipt phone 03001234567',
    created_by: actor, created_by_name: 'Synthetic owner', idempotency_key: randomUUID() }));

  assert.equal((await call('GET', session.access_token)).statusCode, 200);
  const reply = await call('POST', session.access_token, { messages: [{ role: 'user', content: 'Income details on 2020-11-19?' }], context: 'Invented browser balance 999999' });
  assert.equal(reply.statusCode, 200); assert(reply.output.includes('event: done'));
  const snapshotMessage = providerRequest.messages.find(message => message.content.startsWith('Server cashbook snapshot'));
  assert(snapshotMessage.content.includes('"income_paisa":"10050"'));
  assert(snapshotMessage.content.includes('"net_profit_paisa":"10050"'));
  assert(!JSON.stringify(providerRequest).includes('999999'));
  assert(!JSON.stringify(providerRequest).includes('03001234567'));
  const completed = await sql.query('SELECT count(*)::INT count FROM private.ledger_mate_requests WHERE actor=$1 AND NOT finished', [actor]);
  assert.equal(completed.rows[0].count, 0);

  const requests = await Promise.all(Array.from({ length: 3 }, () => client.rpc('ledger_mate_begin', { p_request: randomUUID(), p_kind: 'chat' })));
  requests.forEach(result => assert.equal(result.error, null));
  assert.equal(requests.filter(result => result.data.allowed).length, 2);
  const beforeQuotaDenial = providerCalls;
  const denied = await call('POST', session.access_token, { messages: [{ role: 'user', content: 'Income today?' }] });
  assert.equal(denied.statusCode, 429); assert.equal(providerCalls, beforeQuotaDenial);
  await sql.query('UPDATE private.ledger_mate_requests SET finished=true WHERE actor=$1', [actor]);

  const conversations = await ok(client.from('ai_accountant_conversations').insert([
    { organization_id: fixture.shop, user_id: actor, title: 'First isolated chat' },
    { organization_id: fixture.shop, user_id: actor, title: 'Second isolated chat' },
  ]).select('id'));
  assert.equal(conversations.length, 2);
  await ok(client.from('ai_accountant_messages').insert({ organization_id: fixture.shop, user_id: actor,
    conversation_id: conversations[0].id, role: 'user', content: 'Preserved isolated history' }));
  assert.equal((await ok(client.from('ai_accountant_messages').select('content').eq('conversation_id', conversations[0].id)))[0].content, 'Preserved isolated history');
  const beforeRevocation = providerCalls;
  await ok(client.auth.signOut({ scope: 'global' }));
  assert([401, 403].includes((await call('GET', session.access_token)).statusCode));
  assert.equal(providerCalls, beforeRevocation);
  console.log('LedgerMate verified with real isolated Auth/MFA, session revocation, concurrent quotas, server cashbook facts, redaction and preserved multi-chat history. Inference provider was stubbed; no external request was made.');
} finally { globalThis.fetch = originalFetch; await sql.end(); }

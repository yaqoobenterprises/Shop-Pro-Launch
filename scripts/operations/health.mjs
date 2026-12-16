import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connect, databaseConfig, invariantCounts } from '../recovery/database.mjs';
import { loadBackupEnvironment } from '../recovery/load-env.mjs';

export function assertFreshBackup(value, now = Date.now(), maximumHours = 36) {
  assert.match(value || '', /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/, 'No verified backup heartbeat.');
  const at = Date.parse(value), elapsed = now - at;
  assert.ok(Number.isFinite(at) && elapsed >= -300000 && elapsed <= maximumHours * 3600000, 'Verified backup is stale or its clock is invalid.');
}
async function boundedText(response) {
  const reader = response.body.getReader(), chunks = []; let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 256 * 1024) { await reader.cancel(); throw new Error('Probe response exceeds the public-shell size limit.'); }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}
export async function probePublicApplication(fetcher = fetch) {
  const origin = 'https://shop-pro-launch.vercel.app';
  for (const path of ['/', '/reports', '/sw.js']) {
    const response = await fetcher(origin + path, { redirect: 'error', signal: AbortSignal.timeout(10000), cache: 'no-store' });
    assert.equal(response.status, 200, `Public ${path} is unavailable.`);
    const text = await boundedText(response);
    if (path === '/sw.js') {
      assert.match(response.headers.get('content-type') || '', /javascript/);
      assert.match(response.headers.get('cache-control') || '', /max-age=0/);
      assert.match(text, /shop-pro-shell-/);
      assert.ok(!text.includes('__SHOP_PRO_BUILD__'), 'Unversioned worker deployed.');
    } else {
      assert.match(response.headers.get('content-type') || '', /text\/html/);
      assert.match(response.headers.get('content-security-policy') || '', /object-src 'none'/);
      assert.match(text, /<html[\s>]/i);
    }
  }
  // Unauthenticated request cannot lease AI quota or call its provider.
  const denied = await fetcher(origin + '/api/ai-chat', { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(10000) });
  assert.equal(denied.status, 401, 'AI endpoint did not reject an unauthenticated request.');
  assert.match(denied.headers.get('cache-control') || '', /no-store/);
  await denied.body?.cancel();
}

export async function runHealthCheck() {
  await loadBackupEnvironment();
  await probePublicApplication();
  assertFreshBackup(process.env.SHOP_PRO_LAST_VERIFIED_BACKUP_AT);
  const db = await connect(databaseConfig(process.env.BACKUP_DATABASE_URL));
  try {
    await db.query('BEGIN READ ONLY');
    await invariantCounts(db, await readFile(new URL('../audit_cashbook_readonly.sql', import.meta.url), 'utf8'));
    await db.query('ROLLBACK');
  } finally { await db.query('ROLLBACK').catch(() => {}); await db.end(); }
  console.log('Public shell, unauthenticated API denial, backup freshness and aggregate accounting/security invariants passed.');
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { await runHealthCheck(); }
  catch { console.error('Operational check failed. Review the private recovery/health runbook; no business data or credentials are logged.'); process.exitCode = 1; }
}

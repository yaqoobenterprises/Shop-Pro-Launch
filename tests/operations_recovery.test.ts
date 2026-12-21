import { describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { databaseConfig, pgEnvironment, invariantCounts, tableFingerprints, approvedProject } from '../scripts/recovery/database.mjs';
import { backupDirectory } from '../scripts/recovery/snapshot.mjs';
import { privateRepository } from '../scripts/recovery/archive.mjs';
import { assertFreshBackup, probePublicApplication } from '../scripts/operations/health.mjs';

describe('recovery boundaries', () => {
  it('selects the approved hosted project explicitly', () => {
    expect(approvedProject({})).toBe('xarbzazjzcaezcpstiga');
    expect(approvedProject({ SHOP_PRO_PROJECT_REF: 'iqbkrcgntlaphsjxwtnn' })).toBe('iqbkrcgntlaphsjxwtnn');
    for (const bad of ['IQBK', 'iqbkrcgntlaphsjxwtnn.evil', 'abc']) expect(() => approvedProject({ SHOP_PRO_PROJECT_REF: bad })).toThrow();
    const v2 = { project: 'iqbkrcgntlaphsjxwtnn' };
    expect(databaseConfig('postgresql://postgres.iqbkrcgntlaphsjxwtnn@aws-1-eu-west-2.pooler.supabase.com:5432/postgres', v2).host).toBe('aws-1-eu-west-2.pooler.supabase.com');
    expect(() => databaseConfig('postgresql://postgres.xarbzazjzcaezcpstiga@aws-1-eu-west-2.pooler.supabase.com:5432/postgres', v2)).toThrow();
  });

  it.each([
    'postgresql://postgres@attacker.example/postgres',
    'postgresql://postgres.xarbzazjzcaezcpstiga@wrong.pooler.supabase.com.attacker.example:5432/postgres',
    'postgresql://postgres.wrong@aws-0-region.pooler.supabase.com:5432/postgres',
    'postgresql://postgres.xarbzazjzcaezcpstiga@aws-0-region.pooler.supabase.com:6543/postgres',
    'postgresql://postgres@127.0.0.1/postgres',
    'postgresql://postgres@db.xarbzazjzcaezcpstiga.supabase.co/other_database',
    'postgresql://postgres@db.xarbzazjzcaezcpstiga.supabase.co/host%3Devil',
  ])('rejects a wrong source or transaction pooler', value => expect(() => databaseConfig(value)).toThrow());
  it('requires loopback for a restore and verified TLS for a hosted source', () => {
    expect(() => databaseConfig('postgresql://postgres@db.xarbzazjzcaezcpstiga.supabase.co/postgres', { isolated: true })).toThrow();
    expect(databaseConfig('postgresql://postgres@db.xarbzazjzcaezcpstiga.supabase.co/postgres').ssl.rejectUnauthorized).toBe(true);
    expect(databaseConfig('postgresql://test@127.0.0.1/test', { isolated: true }).ssl).toBe(false);
  });
  it('refuses root/parent output paths and public or mismatched destinations', () => {
    for (const path of ['backups', '../outside', 'backups/../elsewhere']) expect(() => backupDirectory(path)).toThrow();
    expect(() => privateRepository('owner/recovery', { private: false, full_name: 'owner/recovery' })).toThrow();
    expect(() => privateRepository('owner/recovery', { private: true, full_name: 'other/recovery' })).toThrow();
    expect(() => privateRepository('owner/recovery', { private: true, full_name: 'owner/recovery' })).not.toThrow();
  });
  it('does not inherit connection-service overrides or a TLS downgrade into native tools', () => {
    const config = databaseConfig('postgresql://test@127.0.0.1/shop_pro_restore_12345678', { isolated:true });
    const env = pgEnvironment(config,undefined,{PATH:'tools',PGSERVICE:'hosted-production',PGSERVICEFILE:'elsewhere',PGOPTIONS:'-c role=postgres',PGSSLMODE:'allow',PGHOST:'wrong',PGPASSFILE:'wrong',pgservice:'case-insensitive-hosted'});
    expect(env.PGHOST).toBe('127.0.0.1'); expect(env.PGDATABASE).toBe('shop_pro_restore_12345678');
    expect(env.PGSSLMODE).toBe('disable'); expect(env.PATH).toBe('tools');
    for (const name of ['PGSERVICE','PGSERVICEFILE','PGOPTIONS','PGPASSFILE','pgservice']) expect(env[name]).toBeUndefined();
  });
  it('fails a nonzero, malformed or absent financial invariant', async () => {
    for (const rows of [[{ audit_counts: { balance_mismatches: 1 } }], [{ audit_counts: { balance_mismatches: '0' } }], []]) {
      await expect(invariantCounts({ query: vi.fn().mockResolvedValue({ rows }) }, 'SELECT audit')).rejects.toThrow();
    }
    await expect(invariantCounts({ query: vi.fn().mockResolvedValue({ rows: [{ audit_counts: { balance_mismatches: 0 } }] }) }, 'SELECT audit')).resolves.toEqual({ balance_mismatches: 0 });
  });
  it('fingerprints duplicate/null rows, rather than relying on matching counts', async () => {
    const rows = ['{"id":1,"note":null}', '{"id":1,"note":null}'];
    const query = vi.fn().mockResolvedValue({ rows: [] });
    query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ schema: 'public', name: 'proof' }] })
      .mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: rows.map(row => ({ row })) }).mockResolvedValueOnce({ rows: [] });
    const result = await tableFingerprints({ query });
    expect(result['public.proof']).toEqual({ count: 2, sha256: createHash('sha256').update(rows.join('\n') + '\n').digest('hex') });
    expect(query.mock.calls.some(([sql]) => sql.includes('COLLATE "C"'))).toBe(true);
  });
});

describe('free operational detection', () => {
  const now = Date.parse('2026-12-16T12:00:00.000Z');
  it('rejects absent, stale, malformed and future backup heartbeats', () => {
    for (const value of ['', 'yesterday', '2026-12-14T12:00:00.000Z', '2026-12-17T12:00:00.000Z']) expect(() => assertFreshBackup(value, now)).toThrow();
    expect(() => assertFreshBackup('2026-12-16T01:00:00.000Z', now)).not.toThrow();
  });
  const html = () => new Response('<html><body>Shop Pro</body></html>', { headers: { 'content-type': 'text/html', 'content-security-policy': "object-src 'none'" } });
  const worker = () => new Response('shop-pro-shell-1234', { headers: { 'content-type': 'application/javascript', 'cache-control': 'public, max-age=0, must-revalidate' } });
  const denial = () => new Response('{}', { status: 401, headers: { 'cache-control': 'no-store' } });
  it('probes only the fixed public origin without credentials', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(html()).mockResolvedValueOnce(html()).mockResolvedValueOnce(worker()).mockResolvedValueOnce(denial());
    await expect(probePublicApplication(fetcher)).resolves.toBeUndefined();
    expect(fetcher.mock.calls.every(([url, options]) => url.startsWith('https://shop-pro-launch.vercel.app/') && !options.headers?.authorization)).toBe(true);
  });
  it.each(['unavailable', 'wrong HTML', 'unversioned worker', 'unprotected AI', 'oversized response'])('fails on %s', async kind => {
    const first = kind === 'unavailable' ? new Response('down', { status: 503 }) : kind === 'wrong HTML' ? new Response('{}')
      : kind === 'oversized response' ? new Response('x'.repeat(256 * 1024 + 1)) : html();
    const sw = kind === 'unversioned worker' ? new Response('shop-pro-shell-__SHOP_PRO_BUILD__', { headers: { 'content-type': 'application/javascript', 'cache-control': 'max-age=0' } }) : worker();
    const fetcher = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(html()).mockResolvedValueOnce(sw).mockResolvedValueOnce(kind === 'unprotected AI' ? new Response('{}') : denial());
    await expect(probePublicApplication(fetcher)).rejects.toThrow();
  });
});

describe('snapshot storage summary', () => {
  it('records photos per bucket and says plainly that their bytes are not in the archive', async () => {
    const { storageSummary } = await import('../scripts/recovery/snapshot.mjs');
    expect(storageSummary([])).toEqual({ objects: 0, bytes: 0, buckets: [], bytesIncluded: false, catalogIncluded: true });
    expect(storageSummary([{ bucket_id: 'avatars', objects: 3, bytes: '120400' }, { bucket_id: 'people', objects: 1, bytes: 5000 }]))
      .toEqual({ objects: 4, bytes: 125400, buckets: [{ bucket: 'avatars', objects: 3, bytes: 120400 }, { bucket: 'people', objects: 1, bytes: 5000 }], bytesIncluded: false, catalogIncluded: true });
  });
});

describe('v2 health: backup freshness', () => {
  it('passes for a recent successful snapshot and names the age otherwise', async () => {
    const { backupAge } = await import('../scripts/operations/v2-health.mjs');
    const now = Date.parse('2026-12-21T12:00:00Z');
    expect(backupAge([{ conclusion: 'success', updated_at: '2026-12-21T01:30:00Z' }], now, 36)).toBe('');
    expect(backupAge([{ conclusion: 'failure', updated_at: '2026-12-21T01:30:00Z' }, { conclusion: 'success', updated_at: '2026-12-19T01:30:00Z' }], now, 36)).toBe('latest successful snapshot is 59 hours old');
    expect(backupAge([], now, 36)).toBe('no successful snapshot found');
  });
});

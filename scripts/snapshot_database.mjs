import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve, relative, isAbsolute } from 'node:path';
import { randomUUID } from 'node:crypto';
import { databaseConfig, connect, pgTool, inventory, financeChecks, digest, fileDigest } from './recovery/database.mjs';
import { storageInventory, exportStorage } from './recovery/storage.mjs';
import { validateRecoveryConfig } from './recovery/config.mjs';

export async function snapshotDatabase({ databaseUrl, apiUrl, serviceKey, directory, isolated = false, container, recoveryConfig = {} }) {
  const root = resolve('backups'), target = resolve(directory);
  const child = relative(root, target);
  if (!child || child.startsWith('..') || isAbsolute(child) || resolve(root, child) !== target) throw new Error('Backup output must be a new directory inside the ignored backups directory.');
  if (!isolated && (!recoveryConfig.reviewed || !process.env.SHOP_PRO_BACKUP_PROJECT_REF)) throw new Error('Review the recovery configuration and source project before enabling production backups.');
  if (!isolated) validateRecoveryConfig(recoveryConfig);
  const source = new URL(databaseUrl), api = new URL(apiUrl), expected = process.env.SHOP_PRO_BACKUP_PROJECT_REF;
  if (!isolated && (api.protocol !== 'https:' || api.hostname !== `${expected}.supabase.co` || !['postgres:', 'postgresql:'].includes(source.protocol)
    || !(source.hostname === `db.${expected}.supabase.co` || (source.hostname.endsWith('.pooler.supabase.com') && decodeURIComponent(source.username) === `postgres.${expected}`)))) throw new Error('Backup project and connection do not match the approved source.');
  await mkdir(root, { recursive: true }); await mkdir(target, { mode: 0o700 });
  const config = databaseConfig(databaseUrl, isolated), client = await connect(config);
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const snapshotPoint = (await client.query('SELECT pg_export_snapshot() id,transaction_timestamp() as_of')).rows[0];
    const snapshot = snapshotPoint.id;
    const counts = await inventory(client), checks = await financeChecks(client), storage = await storageInventory(client);
    const dump = join(target, 'database.dump');
    const caFile = process.env.SUPABASE_DB_CA_CERT ? join(target, 'database-ca.pem') : undefined;
    if (caFile) await writeFile(caFile, process.env.SUPABASE_DB_CA_CERT, { mode: 0o600 });
    await pgTool('pg_dump', ['--format=custom', '--no-password', `--snapshot=${snapshot}`], config, { output: dump, container, caFile });
    const files = await exportStorage(storage, api.origin, serviceKey, target);
    const latest = await connect(config);
    try { if (digest(await storageInventory(latest)) !== digest(storage)) throw new Error('Storage changed during the snapshot; retry before publishing.'); }
    finally { await latest.end(); }
    const manifest = { format: 'shop-pro-consistent-snapshot-v1', snapshotId: randomUUID(), createdAt: new Date().toISOString(),
      snapshotAsOf: snapshotPoint.as_of, databaseVersion: (await client.query('SHOW server_version')).rows[0].server_version, projectRef: expected || 'ISOLATED',
      dumpSha256: await fileDigest(dump), counts, checks, storage: files, recoveryConfig,
      coverage: ['database schema/data/RLS/functions/triggers/owners', 'Auth database records', 'Storage metadata and verified files'],
      externalConfiguration: 'Auth providers, SMTP, JWT/MFA encryption configuration, platform settings, DNS and deployment secrets require the separately reviewed recovery manifest and secret custody.' };
    await writeFile(join(target, 'manifest.json'), JSON.stringify(manifest, null, 2), { mode: 0o600 });
    await client.query('ROLLBACK'); return { directory: target, manifest };
  } finally { await client.query('ROLLBACK').catch(() => {}); await client.end(); }
}
if (process.argv[1]?.endsWith('snapshot_database.mjs')) {
  try {
    const directory = join('backups', `snapshot-${new Date().toISOString().replaceAll(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`);
    const result = await snapshotDatabase({ databaseUrl: process.env.SUPABASE_DB_URL, apiUrl: process.env.SUPABASE_URL, serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY, directory,
      recoveryConfig: JSON.parse(process.env.BACKUP_RECOVERY_CONFIG_JSON || '{}') });
    if (process.env.GITHUB_OUTPUT) await writeFile(process.env.GITHUB_OUTPUT, `directory=${result.directory}\n`, { flag: 'a' });
    console.log('Consistent database and storage snapshot verified. Encrypt it before any upload.');
  } catch { console.error('Snapshot failed. No backup should be published. Check source access, TLS, dump tooling, recovery configuration and storage consistency.'); process.exitCode = 1; }
}

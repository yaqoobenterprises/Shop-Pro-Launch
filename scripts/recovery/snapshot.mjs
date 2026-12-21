import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve, relative, isAbsolute } from 'node:path';
import { rootCertificates } from 'node:tls';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { SCHEMAS, connect, databaseConfig, pgTool, tableFingerprints, invariantCounts, fileHash, sequencePositions, approvedProject } from './database.mjs';
import { readAuditSql } from './audit.mjs';

/** Storage in the manifest: files per bucket and in total, and an explicit statement that bytes are not in this archive. */
export function storageSummary(rows) {
  const buckets = rows.map(row => ({ bucket: String(row.bucket_id), objects: Number(row.objects), bytes: Number(row.bytes) }));
  const objects = buckets.reduce((n, b) => n + b.objects, 0), bytes = buckets.reduce((n, b) => n + b.bytes, 0);
  return { objects, bytes, buckets, bytesIncluded: false, catalogIncluded: true };
}

export function backupDirectory(directory) {
  const root = resolve('backups'), target = resolve(directory), child = relative(root, target);
  if (!child || child.startsWith('..') || isAbsolute(child)) throw new Error('Use a new private directory under ignored backups/.');
  return target;
}

export async function snapshotDatabase({ connection, directory, isolated = false, onProgress = () => {} }) {
  const target = backupDirectory(directory), config = databaseConfig(connection, { isolated });
  await mkdir(resolve('backups'), { recursive: true });
  await mkdir(target, { mode: 0o700 }); // Existing recovery points are never overwritten.
  const client = await connect(config);
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const snapshot = (await client.query('SELECT pg_export_snapshot() AS id, transaction_timestamp() AS at')).rows[0];
    const auditSql = await readAuditSql();
    const invariants = await invariantCounts(client, auditSql);
    // Uploaded files (profile and people photos) are not financial records. Their catalog rows are in
    // the dump; their bytes live outside Postgres. A photo must never stop the books from being backed
    // up, so the manifest states plainly how many files exist and that their bytes are not included.
    const storage = storageSummary((await client.query(
      "SELECT bucket_id, count(*)::int AS objects, coalesce(sum((metadata->>'size')::bigint), 0)::bigint AS bytes FROM storage.objects GROUP BY bucket_id ORDER BY bucket_id")).rows);
    const roles = (await client.query("SELECT rolname FROM pg_roles WHERE rolname !~ '^pg_' ORDER BY rolname")).rows.map(row => row.rolname);
    const extensions = (await client.query('SELECT e.extname,n.nspname AS schema FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace ORDER BY e.extname')).rows;
    const tables = await tableFingerprints(client), sequences = await sequencePositions(client);
    onProgress('Snapshot fingerprints verified; exporting the native archive.');
    const caFile = join(target, 'database-ca.pem');
    await writeFile(caFile, process.env.BACKUP_DATABASE_CA || rootCertificates.join('\n'), { mode: 0o600, flag: 'wx' });
    const dump = join(target, 'database.dump');
    await pgTool('pg_dump', ['--format=custom', '--no-password', '--lock-wait-timeout=15s', '--no-publications', '--no-subscriptions',
      ...SCHEMAS.flatMap(schema => ['--schema', schema]), `--snapshot=${snapshot.id}`], config, { output: dump, caFile });
    const manifest = {
      format: 'shop-pro-native-snapshot-v1', id: randomUUID(), asOf: snapshot.at.toISOString(),
      source: isolated ? 'ISOLATED' : approvedProject(), schemas: SCHEMAS, tables, sequences, roles, extensions, invariants,
      databaseVersion: (await client.query('SHOW server_version')).rows[0].server_version,
      dumpSha256: await fileHash(dump), storage,
      coverage: ['application/private/Auth/Storage-metadata/migration tables', 'schema/functions/triggers/RLS/ACL definitions', 'shared-snapshot canonical row fingerprints'],
      exclusions: ['Storage file bytes (photos); their catalog rows are included', 'external Auth/SMTP/provider configuration and credentials', 'JWT/MFA/Vault encryption roots',
        'managed platform schemas and role passwords/memberships', 'device-only unsynced work'],
      recoveryWarning: 'Logical restore is not a managed Supabase recovery. Restore into isolation; reconfigure platform roles/services/secrets and verify Auth/MFA before a cutover. Never replay old migrations or overwrite live data.',
    };
    await writeFile(join(target, 'manifest.json'), JSON.stringify(manifest, null, 2), { mode: 0o600, flag: 'wx' });
    await client.query('ROLLBACK');
    return { directory: target, manifest };
  } finally { await client.query('ROLLBACK').catch(() => {}); await client.end(); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = await snapshotDatabase({ connection: process.env.BACKUP_DATABASE_URL,
      directory: process.env.BACKUP_DIRECTORY || `backups/snapshot-${randomUUID()}` });
    // Only paths, never counts, financial data, rows, credentials or database errors.
    console.log(`Read-only snapshot completed at ${result.directory}. Encrypt before upload.`);
  } catch { console.error('Snapshot failed. Nothing may be published. Review source access, invariants, TLS and tooling privately.'); process.exitCode = 1; }
}

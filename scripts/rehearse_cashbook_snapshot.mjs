import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { mkdtemp, open, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { connect, databaseConfig, pgTool } from './recovery/database.mjs';

const project = 'xarbzazjzcaezcpstiga';
const image = 'ghcr.io/supabase/postgres@sha256:b15d862126dd2dac02da524696ccfde2dcce2ceaee0a58973b2727befe492706';
const candidate = resolve(process.argv[2]);
const historicalSkips = new Set(['20261017062800', '20261117054753']);
const releaseVersions = ['20261214200000', '20261214200100', '20261214200200', '20261214200300', '20261214200400'];
const container = `cashbook-restore-${randomBytes(8).toString('hex')}`;
const isolatedDatabase = 'cashbook_restore';
const directory = await mkdtemp(join(process.env.RUNNER_TEMP || tmpdir(), 'cashbook-rehearsal-'));
const archive = join(directory, 'database.dump');
const financialRelations = ['public.transactions', 'public.payment_accounts', 'public.account_ledger_entries',
  'public.account_transfers', 'public.inventory_movements', 'public.party_allocations', 'public.accounting_lines',
  'auth.users', 'public.profiles', 'public.organization_members', 'storage.objects'];
let stage = 'validate the configured Shop Pro connection';
let source;
let started = false;

async function docker(args, input) {
  const child = spawn('docker', args, { stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
  const output = [];
  let diagnostic = '';
  child.stdout.on('data', chunk => output.push(chunk));
  child.stderr.on('data', chunk => { if (diagnostic.length < 4000) diagnostic += chunk.toString(); });
  const exit = new Promise((resolveExit, reject) => {
    child.on('error', reject);
    child.on('close', code => {
      if (code === 0) return resolveExit();
      const error = new Error('Docker command failed.');
      if (/role .* does not exist/.test(diagnostic)) error.code = 'RESTORE_ROLE_MISSING';
      else if (/extension .* (is not available|does not exist)/.test(diagnostic)) error.code = 'RESTORE_EXTENSION_MISSING';
      else if (/already exists/.test(diagnostic)) error.code = 'RESTORE_OBJECT_EXISTS';
      else if (/permission denied|must be (owner|superuser)/.test(diagnostic)) error.code = 'LOCAL_PERMISSION_DENIED';
      else if (/could not (connect|translate host name)|Connection refused/.test(diagnostic)) error.code = 'LOCAL_CONNECTION_UNAVAILABLE';
      else if (/unrecognized configuration parameter/.test(diagnostic)) error.code = 'RESTORE_CONFIGURATION_UNSUPPORTED';
      else if (/could not open extension control file|could not access file/.test(diagnostic)) error.code = 'RESTORE_EXTENSION_FILES_MISSING';
      else if (/constraint|violates/.test(diagnostic)) error.code = 'RESTORE_DATA_CONSTRAINT';
      else if (/archive|unexpected end of file/.test(diagnostic)) error.code = 'RESTORE_ARCHIVE_READ_FAILED';
      reject(error);
    });
  });
  const inputResult = input ? pipeline(createReadStream(input), child.stdin).catch(error => error) : null;
  await exit;
  const inputError = await inputResult;
  if (inputError) throw inputError;
  return Buffer.concat(output).toString().trim();
}

const psql = (args, file) => docker(['exec', '-i', '-e', 'PGTZ=UTC', container, 'psql', '-U', 'supabase_admin',
  '-d', isolatedDatabase, '-XAtq', '-v', 'ON_ERROR_STOP=1', ...args], file);

const rowFingerprints = financialRelations.map(relation => `SELECT '${relation}' AS relation, count(*)::text AS rows,
  md5(coalesce(string_agg(row_hash, '' ORDER BY row_hash), '')) AS fingerprint
  FROM (SELECT md5(to_jsonb(t)::text) AS row_hash FROM ${relation} AS t) AS hashed`).join(' UNION ALL ');
const fingerprintQuery = `SELECT coalesce(jsonb_object_agg(relation, jsonb_build_array(rows, fingerprint)), '{}')
  AS result FROM (${rowFingerprints}) AS fingerprints`;

try {
  const input = process.env.SHOP_PRO_BACKUP_DB_URL;
  if (!input) throw new Error('No database connection received.');
  const endpoint = new URL(input);
  assert(['postgres:', 'postgresql:'].includes(endpoint.protocol));
  assert.equal(endpoint.port || '5432', '5432');
  assert.equal(endpoint.pathname, '/postgres');
  assert(endpoint.password && !decodeURIComponent(endpoint.password).includes('[YOUR-PASSWORD]'));
  assert(endpoint.hostname === `db.${project}.supabase.co` && endpoint.username === 'postgres' ||
    endpoint.hostname.endsWith('.pooler.supabase.com') && decodeURIComponent(endpoint.username) === `postgres.${project}`);

  const migrations = (await readdir(join(candidate, 'supabase/migrations'))).filter(name => /^\d{14}_.+\.sql$/.test(name)).sort();
  const filesByVersion = new Map(migrations.map(name => [name.slice(0, 14), join(candidate, 'supabase/migrations', name)]));
  const expectedBaseline = [...filesByVersion.keys()].filter(version => !historicalSkips.has(version) && !releaseVersions.includes(version));
  assert.equal(expectedBaseline.length, 29);
  assert(releaseVersions.every(version => filesByVersion.has(version)));
  const auditSource = await readFile(join(candidate, 'scripts/audit_cashbook_readonly.sql'), 'utf8');
  const auditQuery = auditSource.slice(auditSource.indexOf('SELECT jsonb_build_object('), auditSource.lastIndexOf('ROLLBACK;'));
  assert(auditQuery.endsWith('AS audit_counts;\n'));

  stage = 'start the disconnected restore database and prepare the dump client';
  await docker(['pull', image]);
  await docker(['run', '--detach', '--rm', '--network', 'none', '--name', container,
    '-e', `POSTGRES_PASSWORD=${randomBytes(24).toString('hex')}`, image]);
  started = true;
  process.env.SHOP_PRO_PG_CLIENT_IMAGE = image;
  // Production roots from the official Supabase CLI at 18b385dfd89c0c54bf5a3518636c82c65e1f9d87.
  process.env.SUPABASE_DB_CA_CERT ||= await readFile(new URL('./recovery/supabase-production-ca.pem', import.meta.url), 'utf8');
  const db = databaseConfig(input);
  const caFile = process.env.SUPABASE_DB_CA_CERT ? join(directory, 'source-ca.pem') : undefined;
  if (caFile) await writeFile(caFile, process.env.SUPABASE_DB_CA_CERT, { mode: 0o600 });

  stage = 'connect to Shop Pro with TLS and check its migration ledger';
  source = await connect({ ...db, options: '-c default_transaction_read_only=on -c lock_timeout=5000' });
  await source.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  await source.query("SET LOCAL TIME ZONE 'UTC'");
  const baseline = await source.query('SELECT version FROM supabase_migrations.schema_migrations ORDER BY version');
  assert.deepEqual(baseline.rows.map(row => row.version), expectedBaseline);
  const version = await source.query('SHOW server_version_num');
  assert(Number(version.rows[0].server_version_num) < 180000);
  console.log('Verified the Shop Pro source and its 29-migration baseline.');

  stage = 'capture the read-only PostgreSQL archive and baseline checks';
  const { id } = (await source.query('SELECT pg_export_snapshot() AS id')).rows[0];
  const before = (await source.query(fingerprintQuery)).rows[0].result;
  const auditBefore = (await source.query(auditQuery)).rows[0].audit_counts;
  const hostedRoles = (await source.query("SELECT rolname FROM pg_roles WHERE left(rolname, 3) <> 'pg_' ORDER BY rolname"))
    .rows.map(row => row.rolname);
  await pgTool('pg_dump', ['--format=custom', '--no-password', '--lock-wait-timeout=5s', `--snapshot=${id}`], db, { output: archive, caFile });
  const file = await open(archive);
  try { assert.equal((await file.read(Buffer.alloc(5), 0, 5, 0)).buffer.toString(), 'PGDMP'); }
  finally { await file.close(); }
  await source.end();
  source = undefined;
  console.log('::notice::Captured a consistent database archive on the runner.');

  stage = 'wait for the disconnected PostgreSQL instance to start';
  for (let second = 0; second < 90; second++) {
    if (await docker(['inspect', '-f', '{{.State.Health.Status}}', container]) === 'healthy') break;
    if (second === 89) throw Object.assign(new Error('Restore database did not become healthy.'), { code: 'LOCAL_START_TIMEOUT' });
    await new Promise(resolveWait => setTimeout(resolveWait, 1000));
  }
  stage = 'create an empty database inside the disconnected PostgreSQL instance';
  await docker(['exec', container, 'createdb', '-U', 'supabase_admin', '--template=template0', isolatedDatabase]);
  stage = 'prepare local placeholders for hosted ownership and grants';
  const localRoles = new Set(JSON.parse(await psql(['-c', "SELECT coalesce(json_agg(rolname), '[]') FROM pg_roles"])));
  const missingRoles = hostedRoles.filter(role => !localRoles.has(role));
  if (missingRoles.length) {
    const rolesFile = join(directory, 'local-roles.sql');
    const commands = missingRoles.map(role => `CREATE ROLE "${role.replaceAll('"', '""')}" NOLOGIN;`);
    await writeFile(rolesFile, commands.join('\n'), { mode: 0o600 });
    await psql(['--single-transaction', '-f', '-'], rolesFile);
  }
  stage = 'restore the database archive in the disconnected PostgreSQL instance';
  await docker(['cp', archive, `${container}:/tmp/cashbook-rehearsal.dump`]);
  try {
    await docker(['exec', '-e', 'PGOPTIONS=-c log_error_verbosity=verbose', container, 'pg_restore', '-U', 'supabase_admin', '-d', isolatedDatabase,
      '--exit-on-error', '--single-transaction', '--no-password', '/tmp/cashbook-rehearsal.dump']);
  } catch (error) {
    if (!error.code) {
      const logs = await docker(['logs', '--tail', '100', container]).catch(() => '');
      error.code = [...logs.matchAll(/ERROR:\s+([A-Z0-9]{5}):/g)].at(-1)?.[1];
    }
    throw error;
  }
  stage = 'match the restored financial and Auth records to the source snapshot';
  assert.deepEqual(JSON.parse(await psql(['-c', fingerprintQuery])), before);
  console.log('::notice::Restored the PostgreSQL archive and matched historical records.');

  stage = 'apply the five approved migrations to the disconnected restore';
  for (const version of releaseVersions) {
    await psql(['--single-transaction', '-f', '-'], filesByVersion.get(version));
    console.log(`Applied ${version} only to the disconnected restore.`);
  }

  stage = 'compare balances, historical records and integrity checks';
  assert.deepEqual(JSON.parse(await psql(['-c', fingerprintQuery])), before);
  const auditAfter = JSON.parse(await psql(['-c', auditQuery]));
  assert.deepEqual(auditAfter, auditBefore);
  const unresolved = Object.keys(auditAfter).filter(check => auditAfter[check] !== 0);
  if (unresolved.length) {
    console.log(`Existing integrity checks requiring review: ${unresolved.join(', ')}.`);
    throw new Error('Pre-existing integrity issues must be reviewed before release.');
  }
  console.log('::notice::Restore and five migrations passed. Historical records matched and all integrity counters were zero.');
  console.log('This is a database rehearsal. No archive was uploaded. Storage files and hosted recovery are outside this run.');
} catch (error) {
  const allowedCodes = new Set(['28P01', '28000', 'ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
    'SELF_SIGNED_CERT_IN_CHAIN', 'RESTORE_ROLE_MISSING', 'RESTORE_EXTENSION_MISSING', 'RESTORE_OBJECT_EXISTS', 'LOCAL_PERMISSION_DENIED',
    'LOCAL_CONNECTION_UNAVAILABLE', 'RESTORE_CONFIGURATION_UNSUPPORTED', 'RESTORE_EXTENSION_FILES_MISSING', 'RESTORE_DATA_CONSTRAINT',
    'RESTORE_ARCHIVE_READ_FAILED', 'LOCAL_START_TIMEOUT']);
  const code = typeof error.code === 'string' && (allowedCodes.has(error.code) || /^[0-9A-Z]{5}$/.test(error.code)) ? ` (${error.code})` : '';
  console.error(`::error::Failed to ${stage}${code}. Raw database output is withheld.`);
  process.exitCode = 1;
} finally {
  if (source) await source.end().catch(() => {});
  if (started) await docker(['stop', container]).catch(() => {});
  await rm(directory, { recursive: true, force: true });
}

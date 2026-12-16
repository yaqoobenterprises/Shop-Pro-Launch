import pg from 'pg';
import { spawn } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { createHash } from 'node:crypto';

export const SCHEMAS = ['public', 'private', 'auth', 'supabase_migrations', 'storage'];
export const quote = value => '"' + value.replaceAll('"', '""') + '"';
export const sha256 = value => createHash('sha256').update(value).digest('hex');
export async function fileHash(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

export function databaseConfig(connection, { isolated = false, project = 'xarbzazjzcaezcpstiga' } = {}) {
  const url = new URL(connection);
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error('A PostgreSQL connection is required.');
  const local = ['127.0.0.1', 'localhost'].includes(url.hostname);
  if (isolated !== local) throw new Error('Isolated operations require a loopback connection; hosted operations require the approved project.');
  if (!local && !(url.hostname === `db.${project}.supabase.co` ||
    (url.hostname.endsWith('.pooler.supabase.com') && decodeURIComponent(url.username) === `postgres.${project}`))) {
    throw new Error('Connection does not match the approved project.');
  }
  if (!local && (url.port && url.port !== '5432' || url.searchParams.has('pgbouncer'))) throw new Error('Use the direct connection or session pooler on port 5432.');
  const database = decodeURIComponent(url.pathname.slice(1));
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(database) || (!local && database !== 'postgres')) throw new Error('Use the explicitly approved database name.');
  return {
    host: url.hostname, port: Number(url.port || 5432), user: decodeURIComponent(url.username),
    database, password: (local ? '' : process.env.BACKUP_DATABASE_PASSWORD) || decodeURIComponent(url.password),
    ssl: local ? false : { rejectUnauthorized: true, ...(process.env.BACKUP_DATABASE_CA ? { ca: process.env.BACKUP_DATABASE_CA } : {}) },
    connectionTimeoutMillis: 15000, statement_timeout: 60000, application_name: 'shop-pro-readonly-recovery',
  };
}
export function pgEnvironment(config, caFile, inherited = process.env) {
  const env = { ...inherited };
  // libpq service/options/passfile defaults must not redirect a restore or
  // silently downgrade the source TLS policy. Supply only our reviewed PG keys.
  for (const key of Object.keys(env)) if (/^PG/i.test(key)) delete env[key];
  return { ...env, PGHOST:config.host, PGPORT:String(config.port), PGUSER:config.user,
    PGDATABASE:config.database, PGPASSWORD:config.password || '', PGCONNECT_TIMEOUT:'15',
    PGSSLMODE:config.ssl === false ? 'disable' : 'verify-full', ...(caFile ? { PGSSLROOTCERT:caFile } : {}) };
}
export async function connect(config) {
  const client = new pg.Client(config);
  await client.connect();
  return client;
}

// Never put a connection string/password in process arguments or return database diagnostics.
export async function pgTool(tool, args, config, { output, input, caFile, diagnosticFile } = {}) {
  if (!['pg_dump', 'pg_restore'].includes(tool)) throw new Error('Unsupported database tool.');
  if (tool === 'pg_restore') {
    if (!['localhost','127.0.0.1'].includes(config.host) || !/^shop_pro_restore_[a-f0-9]{8,32}$/.test(config.database)) throw new Error('Restore requires a disposable loopback database.');
    if (!args.includes('--list')) args = ['--dbname',config.database,...args];
  }
  const env = pgEnvironment(config,caFile);
  let command = tool;
  if (process.env.SHOP_PRO_PG_IMAGE && tool === 'pg_dump') {
    if (!caFile) throw new Error('The container client requires an explicit trusted CA bundle.');
    command = 'docker';
    args = ['run','--rm','--network=host','--log-driver=none',
      ...['PGHOST','PGPORT','PGUSER','PGDATABASE','PGPASSWORD','PGCONNECT_TIMEOUT','PGSSLMODE','PGSSLROOTCERT'].flatMap(name=>['--env',name]),
      '--mount',`type=bind,source=${caFile},target=${caFile},readonly`,process.env.SHOP_PRO_PG_IMAGE,tool,...args];
  }
  const child = spawn(command, args, { env, windowsHide: true, stdio: [input ? 'pipe' : 'ignore', output ? 'pipe' : 'ignore', diagnosticFile ? 'pipe' : 'ignore'] });
  const done = new Promise((resolve, reject) => {
    child.on('error', () => reject(new Error(`${tool} could not start.`)));
    child.on('close', code => code === 0 ? resolve() : reject(new Error(`${tool} failed; private diagnostics are not logged.`)));
  });
  const transfer = output ? pipeline(child.stdout, createWriteStream(output, { mode: 0o600, flags: 'wx' }))
    : input ? pipeline(createReadStream(input), child.stdin) : Promise.resolve();
  const diagnostics = diagnosticFile ? pipeline(child.stderr, createWriteStream(diagnosticFile, { mode:0o600,flags:'wx' })) : Promise.resolve();
  try { await Promise.all([done, transfer, diagnostics]); } catch (error) { child.kill(); throw error; }
}

export async function tableFingerprints(client) {
  await client.query("SET LOCAL TIME ZONE 'UTC'; SET LOCAL DateStyle='ISO, YMD'; SET LOCAL extra_float_digits=3");
  const tables = (await client.query(`SELECT n.nspname AS schema,c.relname AS name FROM pg_class c
    JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=ANY($1) AND c.relkind IN ('r','p')
    AND NOT c.relispartition ORDER BY n.nspname,c.relname`, [SCHEMAS])).rows;
  const result = {};
  // Sorted canonical rows include duplicates and nulls. FETCH bounds client memory;
  // a shared exported snapshot binds this evidence to the dump, despite concurrent writes.
  for (const table of tables) {
    const hash = createHash('sha256'); let count = 0;
    await client.query(`DECLARE recovery_rows NO SCROLL CURSOR FOR SELECT to_jsonb(t)::text AS row
      FROM ${quote(table.schema)}.${quote(table.name)} t ORDER BY to_jsonb(t)::text COLLATE "C"`);
    try {
      while (true) {
        const batch = (await client.query('FETCH FORWARD 1000 FROM recovery_rows')).rows;
        for (const item of batch) { hash.update(item.row); hash.update('\n'); count++; }
        if (batch.length < 1000) break;
      }
    } finally { await client.query('CLOSE recovery_rows'); }
    result[`${table.schema}.${table.name}`] = { count, sha256: hash.digest('hex') };
  }
  return result;
}

export async function sequencePositions(client) {
  return (await client.query(`SELECT schemaname,sequencename,last_value::text FROM pg_sequences
    WHERE schemaname=ANY($1) ORDER BY schemaname,sequencename`, [SCHEMAS])).rows;
}

export async function invariantCounts(client, auditSql) {
  // Reuse the reviewed aggregate diagnostics inside the caller's snapshot.
  const sql = auditSql.replace(/^BEGIN READ ONLY;\s*$/m, '').replace(/^ROLLBACK;\s*$/m, '');
  const results = await client.query(sql);
  const result = (Array.isArray(results) ? results : [results]).find(item => item.rows[0]?.audit_counts);
  if (!result) throw new Error('No financial audit result was returned.');
  const counts = result.rows[0].audit_counts;
  if (!Object.keys(counts).length || Object.values(counts).some(value => !Number.isSafeInteger(value) || value !== 0)) {
    throw new Error('A financial/security invariant failed; do not mark this recovery point verified.');
  }
  return counts;
}

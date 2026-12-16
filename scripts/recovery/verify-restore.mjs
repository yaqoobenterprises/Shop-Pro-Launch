import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { connect, databaseConfig, fileHash, pgTool, quote, tableFingerprints, invariantCounts, SCHEMAS, sequencePositions } from './database.mjs';

// There is deliberately no hosted restore mode and no DROP/clean/overwrite path.
// The caller must provide a freshly-created, empty disposable local database.
export async function verifyRestore({ connection, directory }) {
  const config = databaseConfig(connection, { isolated: true });
  assert.match(config.database, /^shop_pro_restore_[a-f0-9]{8,32}$/);
  const manifest = JSON.parse(await readFile(join(directory, 'manifest.json'), 'utf8'));
  assert.equal(manifest.format, 'shop-pro-native-snapshot-v1');
  assert.deepEqual(manifest.schemas, SCHEMAS);
  assert.equal(await fileHash(join(directory, 'database.dump')), manifest.dumpSha256);
  const client = await connect(config);
  try {
    assert.equal((await client.query("SELECT count(*)::int AS count FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=ANY($1) AND c.relkind IN ('r','p')", [SCHEMAS])).rows[0].count, 0);
    for (const name of manifest.roles) {
      assert.equal(typeof name, 'string');
      if (!(await client.query('SELECT 1 FROM pg_roles WHERE rolname=$1', [name])).rowCount) await client.query(`CREATE ROLE ${quote(name)} NOLOGIN`);
    }
    // Managed extension internals are not part of a schema-filtered pg_dump.
    await client.query('CREATE SCHEMA IF NOT EXISTS extensions');
    for (const extension of manifest.extensions) {
      if (['pgcrypto', 'uuid-ossp'].includes(extension.extname)) {
        assert.ok(['public', 'extensions'].includes(extension.schema));
        await client.query(`CREATE EXTENSION IF NOT EXISTS ${quote(extension.extname)} SCHEMA ${quote(extension.schema)}`);
      }
    }
    // template0 already supplies an empty public schema. Keep it and restore
    // the archived ACL; omit only its CREATE SCHEMA TOC item, without --clean.
    const tocPath = join(directory,`restore-${Date.now()}.toc`);
    await pgTool('pg_restore',['--list',join(directory,'database.dump')],config,{output:tocPath});
    const toc = await readFile(tocPath,'utf8'), schemaEntry = /^\d+;\s+\d+\s+\d+\s+SCHEMA\s+-\s+public\s+.*$/gm;
    assert.equal([...toc.matchAll(schemaEntry)].length,1);
    const filteredPath = tocPath+'.filtered';
    await writeFile(filteredPath,toc.replace(schemaEntry,''),{mode:0o600,flag:'wx'});
    await pgTool('pg_restore', ['--exit-on-error', '--single-transaction', '--no-password', '--no-owner',
      '--no-publications', '--no-subscriptions','--use-list',filteredPath], config, { input: join(directory, 'database.dump'), diagnosticFile:join(directory,`restore-${Date.now()}.log`) });
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    assert.deepEqual(await tableFingerprints(client), manifest.tables);
    const positions = await sequencePositions(client);
    for (const expected of manifest.sequences) {
      const actual = positions.find(item => item.schemaname === expected.schemaname && item.sequencename === expected.sequencename);
      assert.ok(actual);
      if (expected.last_value !== null) assert.ok(actual.last_value !== null && BigInt(actual.last_value) >= BigInt(expected.last_value));
    }
    const auditSql = await readFile(new URL('../audit_cashbook_readonly.sql', import.meta.url), 'utf8');
    const currentInvariants = await invariantCounts(client, auditSql);
    for (const [name,count] of Object.entries(manifest.invariants)) assert.equal(currentInvariants[name],count);
    await client.query('ROLLBACK');
    return { result: 'VERIFIED_ISOLATED_DATABASE_RESTORE', asOf: manifest.asOf, archiveHash: manifest.dumpSha256,
      checks: ['all archived table row counts and SHA-256 fingerprints', 'sequence positions', 'financial/security invariants', 'restored schema/RLS/ACL definitions'],
      limitation: 'Managed Auth/MFA sign-in, platform secrets and independently recovered pending device work are not certified by this database rehearsal.' };
  } finally { await client.query('ROLLBACK').catch(() => {}); await client.end(); }
}

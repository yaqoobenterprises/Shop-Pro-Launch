import assert from 'node:assert/strict';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { connect, databaseConfig, tableFingerprints, invariantCounts } from './database.mjs';
import { readAuditSql } from './audit.mjs';
import { snapshotDatabase } from './snapshot.mjs';
import { execute, rehearseLocalRestore } from './local-cluster.mjs';
import { encryptSnapshot, decryptSnapshot } from './archive.mjs';
import { removeGeneratedPlaintext } from './run-local-backup.mjs';

/**
 * Runs SQL files one after the other, each in one transaction, on a restored copy. After each one every public table
 * (the books) must be exactly as in the source and the accounting checks must pass. Only for made-up data.
 */
async function rehearse(connection, files, tables) {
  const books = all => Object.fromEntries(Object.entries(all).filter(([name]) => name.startsWith('public.')));
  const client = await connect(databaseConfig(connection, { isolated: true }));
  try {
    for (const file of files) {
      const sql = await readFile(resolve(file), 'utf8'), start = performance.now();
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('COMMIT');
      console.log(`- ${file} ran on the restored copy in ${Math.round(performance.now() - start)} ms`);
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      assert.deepEqual(books(await tableFingerprints(client)), books(tables));
      await invariantCounts(client, await readAuditSql());
      await client.query('ROLLBACK');
    }
  } finally { await client.end(); }
}

/**
 * Proves that what the nightly backup saves can be brought back: a fresh read-only snapshot, made by the
 * same code, is encrypted, decrypted and restored into a new empty database on this machine, then every
 * table, every sequence and the accounting checks are compared with the source.
 * The owner's private key never comes to a runner, so the key here is made for this run and thrown away.
 * Whether the owner's own key opens a published file is a separate check on the owner's computer.
 */
export async function restoreDrill({ connection, isolated = false, files = [] }) {
  assert.ok(isolated || !files.length, 'SQL files are rehearsed on made-up data only.');
  const nonce = randomUUID(), snapshotDirectory = resolve(`backups/snapshot-${nonce}`);
  const decrypted = resolve(`backups/decrypt-${nonce}`), keys = resolve(`backups/drill-keys-${nonce}`);
  let step = 'preparing', cluster;
  try {
    await mkdir(resolve('backups'), { recursive: true });
    await mkdir(keys, { mode: 0o700 });
    const identity = join(keys, 'once.key'), encrypted = join(keys, 'snapshot.tar.age');
    await execute('age-keygen', ['-o', identity]);
    const recipient = (await execute('age-keygen', ['-y', identity])).stdout.trim();
    step = 'reading the source';
    const { manifest } = await snapshotDatabase({ connection, directory: snapshotDirectory, isolated });
    // An empty source would make every comparison below pass without proving anything.
    assert.ok(manifest.tables['public.entries']?.count > 0, 'The source has no entries.');
    step = 'encrypting and decrypting';
    const hash = await encryptSnapshot(snapshotDirectory, recipient, encrypted);
    await decryptSnapshot(encrypted, identity, decrypted, hash);
    step = 'restoring and comparing';
    const result = await rehearseLocalRestore(decrypted, files.length ? copy => rehearse(copy, files, manifest.tables) : undefined);
    cluster = result.privateClusterDirectory;
    assert.equal(result.result, 'VERIFIED_ISOLATED_DATABASE_RESTORE');
    return { asOf: result.asOf, tables: Object.keys(manifest.tables).length, checks: result.checks };
  } catch (error) {
    // Only the step is safe to print: a database message can hold business data.
    throw Object.assign(new Error(`The restore test failed while ${step}.`), { cause: error });
  } finally {
    for (const directory of [snapshotDirectory, decrypted, cluster]) if (directory) await removeGeneratedPlaintext(directory).catch(() => {});
    await rm(keys, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const isolated = process.argv.includes('--isolated');
  try {
    // The isolated form reads `supabase status -o json` and only ever accepts a loopback database.
    const files = isolated ? (process.env.SHOP_PRO_REHEARSE ?? '').split(' ').filter(Boolean) : [];
    const result = await restoreDrill({ isolated, files, connection: isolated ? JSON.parse(readFileSync(0, 'utf8')).DB_URL : process.env.BACKUP_DATABASE_URL });
    console.log(`Restore test passed: ${result.tables} tables came back exactly as they were at ${result.asOf}.`);
    for (const check of result.checks) console.log(`- ${check}`);
  } catch (error) {
    console.error(error.message);
    if (isolated) console.error(error.cause);
    process.exitCode = 1;
  }
}

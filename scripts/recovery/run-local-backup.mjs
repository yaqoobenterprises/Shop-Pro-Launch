import assert from 'node:assert/strict';
import { mkdir, writeFile, realpath, rm } from 'node:fs/promises';
import { resolve, relative, basename, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { loadBackupEnvironment } from './load-env.mjs';
import { snapshotDatabase } from './snapshot.mjs';
import { execute, rehearseLocalRestore } from './local-cluster.mjs';
import { verifyPrivateRepository, encryptSnapshot, decryptSnapshot } from './archive.mjs';

export async function removeGeneratedPlaintext(directory) {
  const root = await realpath(resolve('backups')), target = await realpath(directory);
  const child = relative(root, target);
  assert.match(child, /^(?:snapshot|decrypt|restore)-[a-f0-9-]+$/);
  assert.equal(resolve(root, child), target);
  // The resolved absolute target is a generated immediate child of our ignored
  // workspace backup directory. Existing recovery points/other paths are refused.
  await rm(target, { recursive: true });
}

export async function runLocalBackup() {
  await loadBackupEnvironment();
  const repository = process.env.BACKUP_REPOSITORY, identity = process.env.BACKUP_AGE_IDENTITY;
  const recipient = process.env.BACKUP_AGE_RECIPIENT;
  assert.ok(identity && recipient);
  assert.equal((await execute('age-keygen', ['-y', identity])).stdout.trim(), recipient);
  await verifyPrivateRepository(repository); // Before reading business data.
  const nonce = randomUUID(), snapshotDirectory = resolve(`backups/snapshot-${nonce}`);
  const ciphertextDirectory = resolve('backups/recovery-ciphertext');
  await mkdir(ciphertextDirectory, { recursive: true, mode: 0o700 });
  const encryptedFile = join(ciphertextDirectory, `shop-pro-${nonce}.tar.age`);
  let snapshot, restored, result;
  try {
    console.log('Reading one consistent source snapshot.');
    snapshot = await snapshotDatabase({ connection: process.env.BACKUP_DATABASE_URL, directory: snapshotDirectory, onProgress: console.log });
    console.log('Encrypting the snapshot before private publication.');
    const hash = await encryptSnapshot(snapshotDirectory, recipient, encryptedFile);
    const tag = `shop-pro-recovery-${nonce}`;
    await execute('gh', ['release', 'create', tag, encryptedFile, `${encryptedFile}.sha256`, '--repo', repository,
      '--latest=false', '--title', `Encrypted recovery ${snapshot.manifest.asOf}`, '--notes',
      'Age-encrypted native application/Auth database snapshot. Private key is held separately. Never restore over live business data.']);
    // Re-download the off-device artifact before proving decryption and restore.
    const downloaded = join(ciphertextDirectory, `download-${nonce}`);
    await mkdir(downloaded, { mode: 0o700 });
    await execute('gh', ['release', 'download', tag, '--repo', repository, '--pattern', basename(encryptedFile), '--dir', downloaded]);
    console.log('Off-device ciphertext downloaded; verifying decryption and isolated restore.');
    restored = resolve(`backups/decrypt-${nonce}`);
    await decryptSnapshot(join(downloaded, basename(encryptedFile)), identity, restored, hash);
    result = await rehearseLocalRestore(restored);
    const report = { ...result, verifiedAt: new Date().toISOString(), privateRepository: repository, tag, ciphertextSha256: hash };
    await writeFile(join(ciphertextDirectory, `verification-${nonce}.json`), JSON.stringify(report, null, 2), { mode: 0o600, flag: 'wx' });
    await execute('gh', ['variable', 'set', 'SHOP_PRO_LAST_VERIFIED_BACKUP_AT', '--repo', 'yaqoobenterprises/Shop-Pro-Launch', '--body', report.verifiedAt]);
    console.log('Encrypted off-device snapshot downloaded, decrypted and restored. All archived rows and financial/security invariants match.');
    return report;
  } finally {
    if (snapshot) await removeGeneratedPlaintext(snapshotDirectory);
    if (restored && result) await removeGeneratedPlaintext(restored);
    if (result) await removeGeneratedPlaintext(result.privateClusterDirectory);
    // Failed-drill plaintext remains private for diagnosis, never uploaded.
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { await runLocalBackup(); }
  catch { console.error('Backup/recovery drill failed. Freshness was not advanced. Check private diagnostics without publishing data or credentials.'); process.exitCode = 1; }
}

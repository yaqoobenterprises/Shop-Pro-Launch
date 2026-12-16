import { mkdir } from 'node:fs/promises';
import { resolve, basename } from 'node:path';
import { randomUUID } from 'node:crypto';
import { snapshotDatabase } from './snapshot.mjs';
import { encryptSnapshot, verifyPrivateRepository } from './archive.mjs';
import { execute } from './local-cluster.mjs';
import { removeGeneratedPlaintext } from './run-local-backup.mjs';
import { fileHash } from './database.mjs';
import assert from 'node:assert/strict';

// Hosted runner holds only the public encryption recipient, never a recovery key.
// An upload is not a decrypted restore; do not advance the verified-drill heartbeat.
const nonce = randomUUID(), repository = process.env.BACKUP_REPOSITORY;
const directory = resolve(`backups/snapshot-${nonce}`), cipherRoot = resolve('backups/recovery-ciphertext');
try {
  await verifyPrivateRepository(repository);
  const snapshot = await snapshotDatabase({ connection:process.env.BACKUP_DATABASE_URL,directory });
  await mkdir(cipherRoot,{recursive:true,mode:0o700});
  const encrypted = resolve(cipherRoot,`shop-pro-${nonce}.tar.age`);
  const hash = await encryptSnapshot(directory,process.env.BACKUP_AGE_RECIPIENT,encrypted);
  const tag = `shop-pro-recovery-${nonce}`;
  await execute('gh',['release','create',tag,encrypted,encrypted+'.sha256','--repo',repository,'--latest=false',
    '--title',`Encrypted snapshot ${snapshot.manifest.asOf}`,'--notes',
    'Encrypted consistent application/Auth snapshot. Upload checksum verification only; a separate decrypted isolated restore is required before treating this as a verified recovery point.']);
  const download = resolve(cipherRoot,`download-${nonce}`); await mkdir(download,{mode:0o700});
  await execute('gh',['release','download',tag,'--repo',repository,'--pattern',basename(encrypted),'--dir',download]);
  assert.equal(await fileHash(resolve(download,basename(encrypted))),hash);
  console.log('Encrypted private upload downloaded and checksum-verified. No private key or plaintext artifact was uploaded. Restore heartbeat remains unchanged.');
} catch { console.error('Encrypted snapshot publication failed. No verified-restore heartbeat was advanced.'); process.exitCode=1; }
finally { await removeGeneratedPlaintext(directory).catch(()=>{}); }

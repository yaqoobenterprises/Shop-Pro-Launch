import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, basename } from 'node:path';
import { execute } from './local-cluster.mjs';
import { fileHash } from './database.mjs';

export function privateRepository(repository, metadata) {
  assert.match(repository, /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/);
  assert.equal(metadata.private, true, 'Backup publication requires a private repository.');
  assert.equal(metadata.full_name?.toLowerCase(), repository.toLowerCase());
}
export async function verifyPrivateRepository(repository) {
  assert.match(repository, /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/);
  privateRepository(repository, JSON.parse((await execute('gh', ['api', `repos/${repository}`])).stdout));
  const commits = JSON.parse((await execute('gh',['api',`repos/${repository}/commits?per_page=1`])).stdout);
  assert.ok(commits.length, 'Initialize the private recovery repository before reading live data.');
}
export async function encryptSnapshot(directory, recipient, encryptedFile) {
  // age 1.4 defaults to a longer post-quantum hybrid recipient. The age binary
  // validates its checksum/type; keep one bounded native recipient argument.
  assert.match(recipient, /^age1[a-z0-9]{58,4096}$/);
  const packed = join(directory, 'snapshot.tar');
  // Explicit members avoid accidentally packing the tar into itself.
  await execute('tar', ['-C', directory, '-cf', packed, 'database.dump', 'manifest.json']);
  await execute('age', ['-r', recipient, '-o', encryptedFile, packed]);
  const hash = await fileHash(encryptedFile);
  await writeFile(`${encryptedFile}.sha256`, `${hash}  ${basename(encryptedFile)}\n`, { mode: 0o600, flag: 'wx' });
  return hash;
}
export async function decryptSnapshot(encryptedFile, identity, target, expectedHash) {
  assert.match(expectedHash, /^[a-f0-9]{64}$/);
  assert.equal(await fileHash(encryptedFile), expectedHash, 'Encrypted archive checksum does not match.');
  await mkdir(target, { mode: 0o700 });
  const packed = join(target, 'snapshot.tar');
  await execute('age', ['--decrypt', '-i', identity, '-o', packed, encryptedFile]);
  const members = (await execute('tar', ['-tf', packed])).stdout.trim().split(/\r?\n/).sort();
  assert.deepEqual(members, ['database.dump', 'manifest.json']);
  // Never extract arbitrary paths, links or archive-controlled filenames.
  const details = (await execute('tar', ['-tvf', packed])).stdout.trim().split(/\r?\n/);
  assert.ok(details.length === 2 && details.every(line => line.startsWith('-')), 'Archive must contain only two regular files.');
  await execute('tar', ['-C', target, '-xf', packed, 'database.dump', 'manifest.json']);
  const manifest = JSON.parse(await readFile(join(target, 'manifest.json'), 'utf8'));
  assert.equal(await fileHash(join(target, 'database.dump')), manifest.dumpSha256);
  return manifest;
}

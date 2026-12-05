import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { digest } from './database.mjs';
export async function storageInventory(client) {
  const buckets = (await client.query('SELECT to_jsonb(b) data FROM storage.buckets b ORDER BY b.id')).rows.map(row => row.data);
  const objects = (await client.query('SELECT id::TEXT,bucket_id,name,version,updated_at,metadata FROM storage.objects ORDER BY id')).rows;
  return { buckets, objects };
}
export async function exportStorage(inventory, url, key, directory) {
  await mkdir(join(directory, 'objects'), { recursive: true }); const objects = []; let total = 0;
  for (const object of inventory.objects) {
    if (!/^[a-f0-9-]{36}$/i.test(object.id) || object.name.split('/').some(part => ['.', '..'].includes(part))) throw new Error('Storage path requires manual review before backup.');
    if (Number(object.metadata?.size || 0) > 100 * 1024 ** 2) throw new Error('A storage object exceeds this backup profile.');
    const path = `${encodeURIComponent(object.bucket_id)}/${object.name.split('/').map(encodeURIComponent).join('/')}`;
    const response = await fetch(`${url}/storage/v1/object/authenticated/${path}`, { headers: { apikey: key, Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(120000) });
    if (!response.ok) throw new Error('A storage object could not be read; no complete backup will be published.');
    const reader = response.body.getReader(), parts = []; let size = 0;
    while (true) { const { value, done } = await reader.read(); if (done) break; size += value.byteLength; if (size > 100 * 1024 ** 2) { await reader.cancel(); throw new Error('Storage download exceeds the backup limit.'); } parts.push(value); }
    total += size; if (total > 500 * 1024 ** 2) throw new Error('Storage exceeds this backup profile; review capacity before publishing.');
    const bytes = Buffer.concat(parts), etag = String(object.metadata?.eTag || '').replaceAll('"', '');
    if (/^[a-f0-9]{32}$/i.test(etag) && createHash('md5').update(bytes).digest('hex') !== etag.toLowerCase()) throw new Error('Storage changed during backup; retry during a quiet period.');
    const file = `objects/${object.id}.bin`; await writeFile(join(directory, file), bytes, { mode: 0o600 });
    objects.push({ ...object, file, size, sha256: digest(bytes) });
  }
  return { buckets: inventory.buckets, objects, totalBytes: total };
}

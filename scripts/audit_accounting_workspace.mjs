import { readdir, readFile, writeFile, mkdir, copyFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve, join } from 'node:path';

const canonical = resolve(import.meta.dirname, '..');
if (canonical.toLowerCase() !== 'c:\\projects\\shop-pro-launch') throw new Error('Run from the authoritative Shop-Pro-Launch checkout.');
const destination = join(canonical, 'backups', 'accounting', 'workspace-preservation-2026-12-13');
await mkdir(destination, { recursive: true });
const git = (args, cwd = canonical) => execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true }).trim();
const checksum = (bytes) => createHash('sha256').update(bytes).digest('hex');
const preservedFiles = [];
const blobs = join(destination, 'blobs'); await mkdir(blobs, { recursive: true });
async function preserve(path) {
  const bytes = await readFile(path), sha256 = checksum(bytes), copy = join(blobs, sha256);
  try { await writeFile(copy, bytes, { flag: 'wx' }); } catch (error) { if (error.code !== 'EEXIST') throw error; }
  if (checksum(await readFile(copy)) !== sha256) throw new Error(`Archive verification failed for ${path}`);
  preservedFiles.push({ source: path, copy, bytes: bytes.length, sha256 });
}
async function preserveDirectory(path) {
  for (const item of await readdir(path, { withFileTypes: true })) {
    const child = join(path, item.name);
    if (item.isDirectory()) await preserveDirectory(child);
    else if (item.isFile()) await preserve(child);
  }
}
const roots = (await readdir('C:\\Projects', { withFileTypes: true })).filter(x => x.isDirectory() && x.name.startsWith('Shop-Pro'));
const manifest = { createdAt: new Date().toISOString(), canonical, sourceData: [], worktrees: [], safety: 'No project folder was moved or deleted.' };
for (const root of roots) {
  const path = join('C:\\Projects', root.name);
  const entry = { path, head: git(['rev-parse', 'HEAD'], path), status: git(['status', '--short'], path), branch: git(['branch', '--show-current'], path), resources: [] };
  for (const name of ['.env', '.env.local', '.vercel/project.json']) {
    try {
      const bytes = await readFile(join(path, name));
      entry.resources.push({ name, bytes: bytes.length, sha256: checksum(bytes) });
      // Each unique configuration is preserved in this ignored private archive.
      const target = join(destination, root.name, name);
      await mkdir(resolve(target, '..'), { recursive: true });
      await writeFile(target, bytes);
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  if (entry.status) {
    const patch = git(['diff', '--binary', 'HEAD'], path);
    if (patch) await writeFile(join(destination, `${root.name}.patch`), patch + '\n');
    // Preserve untracked source without copying dependencies or project builds.
    const untracked = git(['ls-files', '--others', '--exclude-standard'], path).split('\n').filter(Boolean);
    for (const file of untracked) {
      if (file.startsWith('src/') || file.startsWith('supabase/') || file.startsWith('tests/')) {
        const target = join(destination, root.name, file);
        await mkdir(resolve(target, '..'), { recursive: true });
        await copyFile(join(path, file), target);
      }
    }
  }
  try { entry.backupDirectory = (await stat(join(path, 'backups'))).isDirectory(); } catch { entry.backupDirectory = false; }
  if (path.toLowerCase() !== canonical.toLowerCase()) {
    if (entry.backupDirectory) await preserveDirectory(join(path, 'backups'));
    const untracked = git(['ls-files', '--others', '--exclude-standard'], path).split('\n').filter(Boolean);
    for (const file of untracked) await preserve(join(path, file));
  }
  manifest.worktrees.push(entry);
}
const source = 'C:\\Users\\yaqoo\\Downloads\\shop_pro_ledger_export-2026-12-13.csv';
const bytes = await readFile(source);
const originalCopy = join(destination, 'original-ledger.csv');
await writeFile(originalCopy, bytes);
if (checksum(await readFile(originalCopy)) !== checksum(bytes)) throw new Error('Original CSV copy did not verify.');
manifest.sourceData.push({ source, copy: originalCopy, bytes: bytes.length, sha256: checksum(bytes) });
const bundle = join(destination, 'repository.bundle');
git(['bundle', 'create', bundle, '--all']);
git(['bundle', 'verify', bundle]);
manifest.bundle = { path: bundle, sha256: checksum(await readFile(bundle)), verified: true };
manifest.preservedFiles = preservedFiles;
manifest.uniqueBlobs = new Set(preservedFiles.map(item => item.sha256)).size;
await writeFile(join(destination, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(JSON.stringify({ canonical, manifest: join(destination, 'manifest.json'), preservedWorktrees: manifest.worktrees.length, preservedFiles: preservedFiles.length, uniqueBlobs: manifest.uniqueBlobs, originalVerified: true, bundleVerified: true, deleted: 0 }));

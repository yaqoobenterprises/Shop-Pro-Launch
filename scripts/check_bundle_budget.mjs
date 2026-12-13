import { readFile } from 'node:fs/promises';
import { resolve, relative, isAbsolute } from 'node:path';
import { gzipSync } from 'node:zlib';

// Owner requested the original Motion animations; budget includes that original dependency.
// Measure the public bootstrap, entry and all JavaScript module preloads in Vite's entry HTML.
// Lazy routes/charts do not count toward the initial document's download budget.
const root = resolve('dist'), maximum = 350000;
try {
  const html = await readFile(resolve(root, 'index.html'), 'utf8');
  const assets = [...new Set([...html.matchAll(/(?:src|href)=["']([^"']+\.js)["']/g)].map(match => match[1]))];
  if (!assets.length) throw new Error('No entry JavaScript was found in the build.');
  let total = 0;
  for (const asset of assets) {
    if (!asset.startsWith('/') || asset.startsWith('//')) throw new Error('Unexpected external or relative entry script.');
    const file = resolve(root, asset.slice(1)), child = relative(root, file);
    if (child.startsWith('..') || isAbsolute(child)) throw new Error('Build asset escaped the output directory.');
    total += gzipSync(await readFile(file), { level: 9 }).length;
  }
  console.log(`Initial JavaScript: ${total.toLocaleString('en-US')} gzip bytes across ${assets.length} files (budget ${maximum.toLocaleString('en-US')}).`);
  if (total > maximum) throw new Error('Startup JavaScript exceeds the reviewed budget. Inspect eager imports before increasing it.');
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Could not verify the built JavaScript budget.');
  process.exitCode = 1;
}

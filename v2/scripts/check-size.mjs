import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
const manifest = JSON.parse(readFileSync("dist/.vite/manifest.json", "utf8"));
const files = new Set();
function visit(key) {
  const entry = manifest[key];
  if (!entry) throw new Error(`Missing manifest entry ${key}`);
  if (files.has(entry.file)) return;
  files.add(entry.file);
  for (const child of [
    ...(entry.imports ?? []),
    ...(entry.dynamicImports ?? []),
  ])
    visit(child);
}
for (const [key, entry] of Object.entries(manifest))
  if (entry.isEntry) visit(key);
const bytes = [...files]
  .filter((file) => file.endsWith(".js"))
  .reduce(
    (sum, file) => sum + gzipSync(readFileSync(`dist/${file}`)).length,
    0,
  );
console.log(`Initial JS: ${(bytes / 1024).toFixed(1)} KB gzip / 250 KB`);
if (bytes > 250 * 1024) process.exit(1);

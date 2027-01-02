import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
const manifest = JSON.parse(readFileSync("dist/.vite/manifest.json", "utf8"));
const initial = new Set();
function visit(key) {
  const entry = manifest[key];
  if (!entry) throw new Error(`Missing manifest entry ${key}`);
  if (initial.has(entry.file)) return;
  initial.add(entry.file);
  for (const child of entry.imports ?? []) visit(child);
}
for (const [key, entry] of Object.entries(manifest)) if (entry.isEntry) visit(key);
const size = files =>
  [...files]
    .filter(f => f.endsWith(".js"))
    .reduce((n, f) => n + gzipSync(readFileSync(`dist/${f}`)).length, 0);
const bytes = size(initial),
  total = size(new Set(Object.values(manifest).map(e => e.file)));
console.log(`Initial JS: ${(bytes / 1024).toFixed(1)} KB gzip / 250 KB`);
console.log(`All JS chunks: ${(total / 1024).toFixed(1)} KB gzip`);
if (bytes > 250 * 1024) process.exit(1);
for (const page of ["Items", "Dues", "Journal", "Ledger", "Accounts", "Profit", "Balance", "Settings"]) {
  const entry = manifest[`src/app/books/${page}Page.tsx`];
  if (!entry?.isDynamicEntry || initial.has(entry.file)) throw new Error(`${page} must stay in a lazy chunk`);
}
for (const [key, entry] of Object.entries(manifest))
  if (/books-reports|auth-security|books\/|books-/.test(key) && initial.has(entry.file))
    throw new Error(`Books code entered initial JS: ${key}`);
const text = Object.values(manifest)
  .filter(e => e.file.endsWith(".js"))
  .map(e => readFileSync(`dist/${e.file}`, "utf8"))
  .join("\n");
if (
  Object.keys(manifest).some(k => /src\/dev\//.test(k)) ||
  text.includes("UI kit") ||
  text.includes("Shell screenshot fixture")
)
  throw new Error("Development screens leaked into production");

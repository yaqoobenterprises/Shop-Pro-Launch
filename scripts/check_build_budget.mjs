import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const dist = new URL("../dist/", import.meta.url);
const html = readFileSync(new URL("index.html", dist), "utf8");
const assets = new Set(Array.from(html.matchAll(/(?:src|href)="\/(assets\/[a-zA-Z0-9._/-]+\.(?:js|css))"/g), match => match[1]));
const totals = { js: 0, css: 0 };
for (const asset of assets) {
  totals[asset.endsWith(".js") ? "js" : "css"] += gzipSync(readFileSync(new URL(asset, dist))).byteLength;
}
for (const [kind, limit] of Object.entries({ js: 225, css: 45 })) {
  console.log("Public shell " + kind + " · " + (totals[kind] / 1024).toFixed(1) + " KiB gzip of " + limit + " KiB");
  if (!totals[kind] || totals[kind] > limit * 1024) process.exitCode = 1;
}
const worker = readFileSync(new URL("sw.js", dist), "utf8");
if (!/const CACHE_NAME = 'shop-pro-shell-[0-9a-f]{20}'/.test(worker)) {
  throw new Error("The production build must version the worker cache.");
}

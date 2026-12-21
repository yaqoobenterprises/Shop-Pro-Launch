import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
/** `art`: an illustration file (*.art.ts) may use literal colours for its drawing; every other rule still applies. */
export function violations(source, { art = false } = {}) {
  // Entry numbers in human copy are not CSS colours.
  const text = source.replace(/entry #\d+/gi, "Entry number");
  const errors = [];
  if (/\btext-(?:3xl|4xl|5xl|6xl|7xl|8xl|9xl)\b/.test(text))
    errors.push("font size");
  if (/\bfont-(?:bold|extrabold|black)\b/.test(text))
    errors.push("font weight");
  if (/\brounded-(?:none|xs|xl|2xl|3xl|4xl)\b/.test(text))
    errors.push("radius");
  if (!art && /#[\da-f]{3,8}\b|rgba?\(/i.test(text)) errors.push("raw colour");
  const allowedSizes = new Set([12, 13, 14, 15, 20, 22, 24]),
    radii = new Set([6, 8, 12, 9999]);
  for (const m of text.matchAll(
    /(?:font-size\s*:\s*|fontSize\s*:\s*['"]?)(\d+(?:\.\d+)?)(px|rem|em)?/gi,
  ))
    if (!allowedSizes.has(Number(m[1])) || (m[2] && m[2] !== "px"))
      errors.push("font size");
  for (const m of text.matchAll(
    /(?:border-radius\s*:\s*|borderRadius\s*:\s*['"]?)([^;}\n]+)/gi,
  )) {
    if (m[1].includes("var(")) continue;
    for (const v of m[1].matchAll(/(\d+(?:\.\d+)?)(px|rem|em|%)?/g))
      if (!radii.has(Number(v[1])) || (v[2] && v[2] !== "px"))
        errors.push("radius");
  }
  for (const m of text.matchAll(
    /(?:font-weight\s*:\s*|fontWeight\s*:\s*['"]?)(\d+|bold|bolder)/gi,
  ))
    if (Number(m[1]) > 650 || /bold/i.test(m[1])) errors.push("font weight");
  for (const m of text.matchAll(
    /text-\[(\d+(?:\.\d+)?)(px|rem|em)\]|rounded-\[(\d+(?:\.\d+)?)(px|rem|em)\]|font-\[(\d+)\]/g,
  )) {
    if (m[1] && (!allowedSizes.has(Number(m[1])) || m[2] !== "px"))
      errors.push("font size");
    if (m[3] && (!radii.has(Number(m[3])) || m[4] !== "px"))
      errors.push("radius");
    if (m[5] && Number(m[5]) > 650) errors.push("font weight");
  }
  return [...new Set(errors)];
}
export function checkDirectory(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? checkDirectory(join(dir, entry.name))
      : entry.name === "tokens.css"
        ? []
        : violations(readFileSync(join(dir, entry.name), "utf8"), { art: entry.name.endsWith(".art.ts") }).map(
            (rule) => `${join(dir, entry.name)}: ${rule}`,
          ),
  );
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const errors = checkDirectory("src");
  if (errors.length) {
    console.error(errors.join("\n"));
    process.exit(1);
  }
  console.log("Source tokens: pass");
}

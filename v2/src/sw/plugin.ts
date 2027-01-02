// Builds /sw.js from src/sw/worker.js with this build's precache list and version (tasks/10-design.md).
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import type { Plugin } from "vite";

const here = resolve(import.meta.dirname);
const skip = (file: string) => file === "sw.js" || file.startsWith(".vite/") || file.endsWith(".map");

function publicFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const path = join(d, name);
      if (statSync(path).isDirectory()) walk(path);
      else out.push(relative(dir, path).split("\\").join("/"));
    }
  };
  walk(dir);
  return out;
}

export function serviceWorker(): Plugin {
  let publicDir = "";
  return {
    name: "shop-pro-service-worker",
    apply: "build",
    enforce: "post",
    configResolved(config) {
      publicDir = config.publicDir;
    },
    generateBundle(_, bundle) {
      const hash = createHash("sha256"),
        files = new Map<string, string>();
      for (const [file, output] of Object.entries(bundle)) {
        if (skip(file)) continue;
        files.set(
          file,
          createHash("sha256")
            .update(output.type === "chunk" ? output.code : output.source)
            .digest("hex"),
        );
      }
      if (publicDir)
        for (const file of publicFiles(publicDir)) {
          if (skip(file) || files.has(file)) continue;
          files.set(
            file,
            createHash("sha256")
              .update(readFileSync(join(publicDir, file)))
              .digest("hex"),
          );
        }
      const list = [...files.keys()].sort();
      for (const file of list) hash.update(`${file}:${files.get(file)}\n`);
      const version = hash.digest("hex").slice(0, 12);
      const source = readFileSync(join(here, "worker.js"), "utf8")
        .replace('"__SHOP_PRO_VERSION__"', JSON.stringify(version))
        .replace("__SHOP_PRO_PRECACHE__", JSON.stringify(list.map(file => `/${file}`)));
      this.emitFile({ type: "asset", fileName: "sw.js", source });
    },
  };
}

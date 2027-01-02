// Fails when files in src import each other in a circle at run time. Then one of them runs before the other is ready.
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

/** What a file still imports once it is JavaScript. Types are gone by then, so a circle of only types is fine.
 *  `import()` is left out: it runs later, when every file is ready. */
export function runtimeImports(source, fileName = "file.tsx") {
  const { outputText } = ts.transpileModule(source, {
    fileName,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      jsx: ts.JsxEmit.Preserve,
      verbatimModuleSyntax: false,
    },
  });
  return ts
    .createSourceFile("file.jsx", outputText, ts.ScriptTarget.ES2022)
    .statements.filter(s => (ts.isImportDeclaration(s) || ts.isExportDeclaration(s)) && s.moduleSpecifier)
    .map(s => s.moduleSpecifier.text);
}

/** Groups of files that reach each other, from a map of file to the files it imports. */
export function cycles(graph) {
  const found = [],
    order = new Map(),
    low = new Map(),
    stack = [];
  const visit = file => {
    order.set(file, order.size);
    low.set(file, order.get(file));
    stack.push(file);
    for (const next of graph.get(file) ?? []) {
      if (!order.has(next)) visit(next);
      if (stack.includes(next)) low.set(file, Math.min(low.get(file), low.get(next)));
    }
    if (low.get(file) !== order.get(file)) return;
    const group = stack.splice(stack.indexOf(file));
    if (group.length > 1 || graph.get(file)?.includes(file)) found.push(group.sort());
  };
  for (const file of graph.keys()) if (!order.has(file)) visit(file);
  return found;
}

const filesIn = dir =>
  readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
    entry.isDirectory()
      ? filesIn(join(dir, entry.name))
      : /(?<!\.d)\.tsx?$/.test(entry.name)
        ? [resolve(dir, entry.name)]
        : [],
  );
const fileOf = path =>
  [path, `${path}.ts`, `${path}.tsx`, join(path, "index.ts"), join(path, "index.tsx")].find(
    p => existsSync(p) && statSync(p).isFile(),
  );
export function graphOf(dir) {
  return new Map(
    filesIn(dir).map(file => [
      file,
      runtimeImports(readFileSync(file, "utf8"), file)
        .filter(name => name.startsWith("."))
        .map(name => {
          const found = fileOf(resolve(dirname(file), name));
          if (!found) throw new Error(`${relative("", file)} imports ${name}, which was not found`);
          return found;
        }),
    ]),
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const graph = graphOf("src"),
    found = cycles(graph);
  for (const group of found)
    console.error(`Files import each other in a circle: ${group.map(f => relative("", f)).join(", ")}`);
  if (found.length) process.exit(1);
  console.log(`Import cycles: none in ${graph.size} files`);
}

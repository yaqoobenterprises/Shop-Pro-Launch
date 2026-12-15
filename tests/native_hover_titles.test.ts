import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? sourceFiles(path) : /\.tsx$/.test(path) ? [path] : [];
  });
}

describe("Native hover tooltip policy", () => {
  it("does not attach browser title tooltips to native JSX controls or text", () => {
    const violations: string[] = [];
    for (const path of sourceFiles("src")) {
      const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      const visit = (node: ts.Node) => {
        if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
          const tag = node.tagName.getText(source);
          // An iframe title is its accessible name, not redundant UI decoration.
          if (/^[a-z]/.test(tag) && tag !== "iframe" && node.attributes.properties.some(
            property => ts.isJsxAttribute(property) && property.name.getText(source) === "title",
          )) {
            violations.push(path + ":" + (source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1));
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
    }
    expect(violations).toEqual([]);
  });
});

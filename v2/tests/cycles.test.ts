import { expect, it } from "vitest";
import { cycles, runtimeImports } from "../scripts/check-cycles.mjs";

it("finds a circle of two, of three and of one, and leaves a straight chain alone", () => {
  const graph = (edges: Record<string, string[]>) => cycles(new Map(Object.entries(edges)));
  expect(graph({ a: ["b"], b: ["a"], c: ["a"] })).toEqual([["a", "b"]]);
  expect(graph({ a: ["b"], b: ["c"], c: ["a"] })).toEqual([["a", "b", "c"]]);
  expect(graph({ a: ["a"] })).toEqual([["a"]]);
  expect(graph({ a: ["b", "c"], b: ["d"], c: ["d"], d: [] })).toEqual([]);
});

it("counts only what is still imported when the app runs", () => {
  expect(runtimeImports('import { a } from "./a"; a();')).toEqual(["./a"]);
  expect(runtimeImports('export { a } from "./a"; export * from "./b";')).toEqual(["./a", "./b"]);
  expect(runtimeImports('import "./a";')).toEqual(["./a"]);
  expect(runtimeImports('import { B } from "./b"; export const c = <B />;')).toEqual(["./b"]);
  expect(runtimeImports('import type { A } from "./a"; export type { B } from "./b";')).toEqual([]);
  expect(runtimeImports('import { A } from "./a"; export const b = (a: A) => a;')).toEqual([]);
  expect(runtimeImports('export const load = () => import("./a");')).toEqual([]);
});

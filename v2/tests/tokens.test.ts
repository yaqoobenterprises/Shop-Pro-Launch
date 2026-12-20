import { expect, it } from "vitest";
import { violations } from "../scripts/check-tokens.mjs";
it.each([
  "color:#fff",
  "color:rgb(1 2 3)",
  "font-size:16px",
  "fontSize: 18",
  "border-radius:10px",
  "borderRadius: 4",
  "font-weight:700",
  'fontWeight: "bold"',
  "text-[16px]",
  "rounded-[10px]",
  "font-[700]",
])("token gate rejects %s", (source) => {
  expect(violations(source).length).toBeGreaterThan(0);
});
it("token gate accepts design values, tokens and human entry numbers", () => {
  expect(
    violations(
      "font-size:14px;border-radius:8px;font-weight:600;color:var(--ink); Entry #482",
    ),
  ).toEqual([]);
});

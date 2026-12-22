import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const css = readFileSync(
  new URL("../src/styles/tokens.css", import.meta.url),
  "utf8",
);
function declarations(body: string) {
  return Object.fromEntries(
    [...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [
      m[1]!,
      m[2]!.trim(),
    ]),
  );
}
const light = declarations(css.match(/:root\s*\{([^}]+)\}/)![1]!);
const dark = {
  ...light,
  ...declarations(css.match(/:root\[data-theme="dark"\]\s*\{([^}]+)\}/)![1]!),
};
function resolve(tokens: Record<string, string>, name: string): string {
  const value = tokens[name];
  if (!value) throw new Error(`Missing ${name}`);
  const alias = value.match(/^var\((--[\w-]+)\)$/);
  return alias ? resolve(tokens, alias[1]!) : value;
}
function luminance(hex: string) {
  const channels = hex
    .slice(1)
    .match(/../g)!
    .map((c) => {
      const s = parseInt(c, 16) / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
  return channels[0]! * 0.2126 + channels[1]! * 0.7152 + channels[2]! * 0.0722;
}
function contrast(a: string, b: string) {
  const x = luminance(a),
    y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
for (const [theme, tokens] of [
  ["light", light],
  ["dark", dark],
] as const) {
  for (const foreground of ["--line-strong", "--chart-out"])
    for (const background of ["--surface", "--bg"]) {
      it(`${theme}: ${foreground} contrasts at least 3:1 with ${background}`, () => {
        expect(tokens["--chart-out"]).toBe("var(--line-strong)");
        expect(resolve(tokens, "--line-strong")).toBe(
          theme === "light" ? "#848b87" : "#6a746f",
        );
        expect(
          contrast(resolve(tokens, foreground), resolve(tokens, background)),
        ).toBeGreaterThanOrEqual(3);
      });
    }
}
it("rejects the prior expense colours and a border matching its surface", () => {
  expect(contrast("#c9c9cf", resolve(light, "--surface"))).toBeLessThan(3);
  expect(contrast("#4a4a52", resolve(dark, "--surface"))).toBeLessThan(3);
  expect(contrast("#ffffff", "#ffffff")).toBe(1);
});
it("system dark uses the same contrast tokens and Tailwind maps line-strong", () => {
  const system = declarations(
    css.match(
      /:root:not\(\[data-theme="light"\]\):not\(\[data-theme="dark"\]\)\s*\{([^}]+)\}/,
    )![1]!,
  );
  expect(system["--line-strong"]).toBe(dark["--line-strong"]);
  expect(system["--chart-out"]).toBe("var(--line-strong)");
  expect(css).toContain("--color-line-strong: var(--line-strong)");
});

// The sidebar is a dark brand surface in both themes: its text, active item and button stay readable.
for (const [theme, tokens] of [["light", light], ["dark", dark]] as const)
  for (const [fg, bg, min] of [["--nav-ink", "--nav-bg", 4.5], ["--nav-ink-2", "--nav-bg", 4.5], ["--nav-ink", "--nav-active", 4.5], ["--nav-ink-2", "--nav-hover", 4.5], ["--nav-cta-ink", "--nav-cta", 4.5], ["--ink-3", "--surface", 4.5], ["--ink-2", "--bg", 4.5]] as const)
    it(`${theme}: ${fg} on ${bg} is at least ${min}:1`, () => {
      expect(contrast(resolve(tokens, fg), resolve(tokens, bg))).toBeGreaterThanOrEqual(min);
    });

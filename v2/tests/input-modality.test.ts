// @vitest-environment jsdom
import { expect, it } from "vitest";
import { trackInputModality } from "../src/lib/input-modality";
import { readFileSync } from "node:fs";

/** The same CSS whatever its line breaks and indents. A space that means "inside" (`:root :focus`) stays. */
const flat = (css: string) =>
  css
    .replace(/\s+/g, " ")
    .replace(/ ?([{};,]) ?/g, "$1")
    .replace(/\( | \)/g, m => m.trim());

it("a click hides the focus ring on buttons; any key brings it back; fields keep their own focus style", () => {
  const stop = trackInputModality();
  window.dispatchEvent(new Event("pointerdown"));
  expect(document.documentElement.dataset.input).toBe("pointer");
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" }));
  expect(document.documentElement.dataset.input).toBe("keyboard");
  // A shortcut like Ctrl K is not counted as moving around with the keyboard.
  window.dispatchEvent(new Event("pointerdown"));
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true }));
  expect(document.documentElement.dataset.input).toBe("pointer");
  stop();
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" }));
  expect(document.documentElement.dataset.input).toBe("pointer");
  const css = flat(readFileSync("src/styles/ui.css", "utf8"));
  expect(css).toContain(
    flat(
      ':root[data-input="pointer"] :focus-visible:not(input, textarea, select, [contenteditable]) { outline: none; }',
    ),
  );
  // Fields never draw an outline outside their border: the border turns green with a soft ring.
  const field = css.slice(
    css.indexOf(".input:focus-visible,"),
    css.indexOf("}", css.indexOf(".input:focus-visible,")),
  );
  expect(field).toContain("outline: none;");
  expect(field).toContain("box-shadow: 0 0 0 3px var(--focus-ring);");
});

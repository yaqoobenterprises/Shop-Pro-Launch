import { expect, type Page } from "@playwright/test";
import axe from "axe-core";
import { mkdirSync } from "node:fs";
/** Runs in the page: text a box hides without saying so (no "…"), buttons outside the screen, and buttons on top of each other. */
function cutOrCovered(): string[] {
  const found: string[] = [],
    name = (el: Element) =>
      `${el.tagName.toLowerCase()}.${el.className} "${(el.textContent ?? "").trim().slice(0, 40)}"`;
  const top = [...document.querySelectorAll('[role="dialog"]')].at(-1) ?? document.body,
    seen = (el: Element) => {
      const b = el.getBoundingClientRect();
      return b.width > 1 && b.height > 1 && getComputedStyle(el).visibility !== "hidden";
    };
  for (const el of top.querySelectorAll("*")) {
    const style = getComputedStyle(el),
      own = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent!.trim());
    if (
      own &&
      seen(el) &&
      /hidden|clip/.test(style.overflowX) &&
      style.textOverflow !== "ellipsis" &&
      el.scrollWidth > el.clientWidth + 1
    )
      found.push(`cut: ${name(el)}`);
  }
  const buttons = [...top.querySelectorAll("button, a.button")]
    .filter(seen)
    .map(el => ({ el, b: el.getBoundingClientRect() }));
  buttons.forEach(({ el, b }, i) => {
    if (top !== document.body && (b.left < -1 || b.right > innerWidth + 1))
      found.push(`outside: ${name(el)}`);
    for (const other of buttons.slice(i + 1))
      if (
        !el.contains(other.el) &&
        !other.el.contains(el) &&
        top !== document.body &&
        Math.min(b.right, other.b.right) - Math.max(b.left, other.b.left) > 2 &&
        Math.min(b.bottom, other.b.bottom) - Math.max(b.top, other.b.top) > 2
      )
        found.push(`covered: ${name(el)} and ${name(other.el)}`);
  });
  return found;
}
/** Keeps a picture, then fails on sideways scroll, cut or covered text and serious accessibility problems. */
export async function check(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready);
  mkdirSync("review/54", { recursive: true });
  await page.screenshot({ path: `review/54/${name}.png` });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    "sideways scroll",
  ).toBeLessThanOrEqual(0);
  expect(await page.evaluate(cutOrCovered), "cut or covered").toEqual([]);
  await page.addScriptTag({ content: axe.source });
  const violations = await page.evaluate(async () =>
    (
      await (window as unknown as { axe: typeof axe }).axe.run(document, {
        runOnly: ["wcag2a", "wcag2aa", "wcag21aa", "best-practice"],
      })
    ).violations
      .filter(v => v.impact === "serious" || v.impact === "critical")
      .map(v => ({ id: v.id, nodes: v.nodes.map(n => n.target) })),
  );
  expect(violations).toEqual([]);
}

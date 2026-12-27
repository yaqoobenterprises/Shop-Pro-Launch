// Release 1 (27 Dec 2026) in a real browser, on the phones the plan names: no figure is cut, no two cells overlap,
// nothing scrolls sideways, and every new screen passes the accessibility rules. The pictures are kept with the run.
import { test, expect, type Page } from "@playwright/test";
import axe from "axe-core";
import { mkdirSync } from "node:fs";
const phones = [[320, 640], [390, 844], [430, 932]] as const;
test.beforeEach(async ({ page }) => {
  page.setDefaultTimeout(10000);
  await page.addInitScript(() => Object.defineProperty(navigator, "onLine", { configurable: true, value: false }));
  await page.clock.install({ time: new Date("2026-12-20T10:30:00Z") });
});
/** Runs in the page: text a box hides without saying so (no "…"), buttons outside the screen, and buttons on top of each other. */
function cutOrCovered(): string[] {
  const found: string[] = [], name = (el: Element) => `${el.tagName.toLowerCase()}.${el.className} "${(el.textContent ?? "").trim().slice(0, 40)}"`;
  const top = [...document.querySelectorAll('[role="dialog"]')].at(-1) ?? document.body, seen = (el: Element) => { const b = el.getBoundingClientRect(); return b.width > 1 && b.height > 1 && getComputedStyle(el).visibility !== "hidden"; };
  for (const el of top.querySelectorAll("*")) {
    const style = getComputedStyle(el), own = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent!.trim());
    if (own && seen(el) && /hidden|clip/.test(style.overflowX) && style.textOverflow !== "ellipsis" && el.scrollWidth > el.clientWidth + 1) found.push(`cut: ${name(el)}`);
  }
  const buttons = [...top.querySelectorAll("button, a.button")].filter(seen).map(el => ({ el, b: el.getBoundingClientRect() }));
  buttons.forEach(({ el, b }, i) => {
    if (top !== document.body && (b.left < -1 || b.right > innerWidth + 1)) found.push(`outside: ${name(el)}`);
    for (const other of buttons.slice(i + 1)) if (!el.contains(other.el) && !other.el.contains(el) && top !== document.body && Math.min(b.right, other.b.right) - Math.max(b.left, other.b.left) > 2 && Math.min(b.bottom, other.b.bottom) - Math.max(b.top, other.b.top) > 2) found.push(`covered: ${name(el)} and ${name(other.el)}`);
  });
  return found;
}
async function check(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready);
  mkdirSync("review/54", { recursive: true });
  await page.screenshot({ path: `review/54/${name}.png` });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), "sideways scroll").toBeLessThanOrEqual(0);
  expect(await page.evaluate(cutOrCovered), "cut or covered").toEqual([]);
  await page.addScriptTag({ content: axe.source });
  const violations = await page.evaluate(async () => (await (window as unknown as { axe: typeof axe }).axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21aa", "best-practice"] })).violations.filter(v => v.impact === "serious" || v.impact === "critical").map(v => ({ id: v.id, nodes: v.nodes.map(n => n.target) })));
  expect(violations).toEqual([]);
}
/** Every figure is inside its box and every box inside the card. */
async function figuresFit(page: Page) {
  for (const box of await page.locator(".tt").all()) {
    const [outer, inner, card] = await Promise.all([box.boundingBox(), box.locator("strong .roll-inner").boundingBox(), page.locator(".card.today").boundingBox()]);
    expect(inner!.x).toBeGreaterThanOrEqual(outer!.x); expect(inner!.x + inner!.width).toBeLessThanOrEqual(outer!.x + outer!.width + 0.5);
    expect(outer!.x + outer!.width).toBeLessThanOrEqual(card!.x + card!.width);
  }
}
for (const [width, height] of [...phones, [1366, 768]] as const) {
  test(`Today shows Rs 131,506.78 and bigger in full at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/dev/shell?daily=1&screen=entry");
    for (const amount of ["131506.78", "2845900.50"]) {
      await page.getByLabel("Amount", { exact: true }).fill(amount);
      await page.getByRole("button", { name: "Post entry" }).click();
      await expect(page.getByLabel("Amount", { exact: true })).toHaveValue("");
      await figuresFit(page);
    }
    await page.locator(".card.today").scrollIntoViewIfNeeded();
    await check(page, `today-${width}`);
  });
}
for (const [width, height] of phones) {
  test(`journal lines stand apart at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/dev/shell?books=1&screen=journal");
    const rows = page.locator(".journal-table tbody tr");
    await expect(rows.first()).toBeVisible();
    for (const row of (await rows.all()).slice(0, 14)) {
      const cells = (await Promise.all((await row.locator("td").all()).map(td => td.boundingBox()))).filter(b => b && b.width > 0) as { x: number; y: number; width: number; height: number }[];
      cells.forEach((a, i) => cells.slice(i + 1).forEach(b => expect(a.x + a.width <= b.x + 1 || b.x + b.width <= a.x + 1 || a.y + a.height <= b.y + 1 || b.y + b.height <= a.y + 1).toBe(true)));
    }
    await check(page, `journal-${width}`);
  });
  test(`the advance question and the person's page fit at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/dev/shell?books=1&screen=receivables");
    await page.getByRole("link", { name: "Receive", exact: true }).first().click();
    await expect(page.getByLabel("Amount", { exact: true })).toHaveValue("8,500");
    await page.getByLabel("Amount", { exact: true }).fill("131506.78");
    await check(page, `payment-${width}`);
    await page.getByRole("button", { name: "Post entry" }).click();
    await expect(page.getByRole("dialog", { name: "Keep Rs 123,006.78 as an advance?" })).toBeVisible();
    await check(page, `advance-${width}`);
    await page.getByRole("button", { name: "Keep as advance" }).click();
    await expect(page).toHaveURL(/\/entry\?kind=receive$/);
  });
  test(`a refused person has its own review at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/dev/shell?daily=1&screen=refused-person");
    await page.getByRole("button", { name: "1 not saved" }).click();
    await check(page, `not-saved-list-${width}`);
    await page.getByRole("button", { name: "Review" }).first().click();
    const review = page.getByRole("dialog", { name: "Not saved" }).filter({ has: page.getByRole("heading", { name: "New customer: Ahmed Khan" }) });
    await expect(review).toContainText("1 entry waits for this");
    await expect(review.getByRole("button", { name: "Use the Ahmed Khan already saved" })).toBeVisible();
    await check(page, `not-saved-review-${width}`);
  });
}
test("waiting work is explained beside the sync label", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/dev/shell?daily=1&screen=entry");
  await page.getByLabel("Amount", { exact: true }).fill("500");
  await page.getByRole("button", { name: "Post entry" }).click();
  await page.getByRole("button", { name: "Offline · 1 pending" }).click();
  await expect(page.getByRole("dialog", { name: "Waiting to sync" })).toContainText("1 change is waiting");
  await check(page, "waiting-1366");
});
test("a printed statement is readable paper", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.addInitScript(() => { window.print = () => {}; });
  await page.goto("/dev/shell?daily=1&screen=people");
  await page.getByRole("row").filter({ hasText: "Ahmed Khan" }).click();
  await check(page, "person-1366");
  const paper = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Print", exact: true }).click();
  const statement = await paper;
  await expect(statement.getByText("Ahmed Khan owes Rs 4,500")).toBeVisible();
  mkdirSync("review/54", { recursive: true });
  await statement.screenshot({ path: "review/54/statement-paper.png", fullPage: true });
});

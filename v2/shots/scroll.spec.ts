// Scroll bars: one for the page, none inside it, nothing sideways, and nothing moves when a bar comes or goes.
import { test, expect, type Page } from "@playwright/test";
import { check } from "./look";
// Playwright hides scroll bars unless told not to; here they are what is looked at.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });
const pages = [
  "overview",
  "transactions",
  "people",
  "items",
  "accounts",
  "journal",
  "ledger",
  "receivables",
  "payables",
  "profit",
  "balance",
];
/** Boxes inside the page that scroll up and down, or sideways, apart from the few that are meant to. */
const inner = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("main *")].flatMap(el => {
      const s = getComputedStyle(el),
        scrolls = (v: string) => v === "auto" || v === "scroll",
        name = `${el.tagName.toLowerCase()}.${el.className}`;
      if (el.matches(".filter-chips, .segmented") || !el.getClientRects().length) return [];
      return [
        ...(scrolls(s.overflowY) && el.scrollHeight > el.clientHeight + 1 ? [`up and down: ${name}`] : []),
        ...(scrolls(s.overflowX) && el.scrollWidth > el.clientWidth + 1 ? [`sideways: ${name}`] : []),
      ];
    }),
  );
test.beforeEach(async ({ page }) => {
  page.setDefaultTimeout(10000);
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false }),
  );
  await page.clock.install({ time: new Date("2026-12-20T10:30:00Z") });
});
const go = (page: Page, path: string) =>
  page.evaluate(to => {
    history.pushState(null, "", to);
    dispatchEvent(new PopStateEvent("popstate"));
  }, path);
for (const [width, height] of [
  [320, 640],
  [430, 932],
  [768, 1024],
  [1366, 768],
] as const)
  test(`every page has one scroll bar at most at ${width}`, async ({ page }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width, height });
    await page.goto("/dev/shell?daily=1&screen=overview&volume=600");
    await expect(page.locator(".page-header h1")).toBeVisible();
    const found: string[] = [],
      lefts = new Set<number>();
    for (const name of pages) {
      await go(page, `/${name}?period=all`);
      await expect(page.locator(".first-sync")).toHaveCount(0);
      await page.waitForTimeout(150);
      if (
        await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)
      )
        found.push(`${name}: the page scrolls sideways`);
      found.push(...(await inner(page)).map(x => `${name}: ${x}`));
      lefts.add(
        await page.evaluate(() => Math.round(document.querySelector("main")!.getBoundingClientRect().width)),
      );
    }
    expect(found).toEqual([]);
    expect([...lefts], "the page keeps its width, long or short").toHaveLength(1);
  });
test("a long ledger scrolls with the page and keeps its header", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/dev/shell?daily=1&screen=ledger&volume=2000&period=all");
  const table = page.getByRole("table", { name: "Ledger" });
  await expect(table).toBeVisible();
  const count = Number(await table.getAttribute("aria-rowcount"));
  expect(count).toBeGreaterThan(200);
  expect(await table.locator("tbody tr").count()).toBeLessThan(80);
  await expect(async () => {
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await expect(table.locator(`tr[aria-rowindex="${count}"]`)).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 10000 });
  const head = (await table.locator("thead").boundingBox())!,
    bar = (await page.locator(".page-header").boundingBox())!;
  expect(Math.abs(head.y - (bar.y + bar.height))).toBeLessThanOrEqual(2);
  await check(page, "scroll-ledger-end");
});
for (const theme of ["light", "dark"] as const)
  test(`a window over the page moves nothing, ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.addInitScript(t => localStorage.setItem("shop-pro-theme", t), theme);
    await page.goto("/dev/shell?daily=1&screen=transactions&volume=600&period=all");
    const heading = page.locator(".page-header h1"),
      main = page.locator("main");
    await expect(heading).toBeVisible();
    const before = await main.boundingBox();
    await page.keyboard.press("Control+k");
    await expect(page.getByRole("dialog")).toBeVisible();
    expect((await main.boundingBox())!.width).toBe(before!.width);
    await page.screenshot({ path: `review/54/scroll-window-${theme}.png` });
  });

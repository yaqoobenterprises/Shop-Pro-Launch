import { test, expect } from "@playwright/test";
// Phones are where most new users open Shop Pro. Every main screen must fit 390 px
// without sideways scrolling, and data tables must actually show their rows.
const screens = [
  ["overview", "daily=1&screen=overview"],
  ["entry", "daily=1&screen=entry"],
  ["transactions", "daily=1&screen=transactions"],
  ["people", "daily=1&screen=people"],
  ["receivables", "books=1&screen=receivables"],
  ["balance", "books=1&screen=balance"],
  ["items", "books=1&screen=items"],
  ["ledger", "books=1&screen=ledger"],
  ["accounts", "books=1&screen=accounts"],
  ["journal", "books=1&screen=journal"],
] as const;
for (const [name, query] of screens) {
  test(`phone ${name} fits 390 px and shows its rows`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.clock.install({ time: new Date("2026-12-20T10:30:00Z") });
    await page.goto(`/dev/shell?${query}`);
    await expect(page.locator("#page-title")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    const lists = page.locator('table[data-mobile="list"] tbody tr:not([aria-hidden="true"])');
    if (["transactions", "people", "receivables", "items", "ledger", "accounts"].includes(name)) {
      await expect(lists.first()).toBeVisible();
      const box = await lists.first().boundingBox();
      expect(box!.height).toBeGreaterThan(24);
      // List rows carry a title and a value on one line, never "label: value" stacks.
      expect(await page.locator('table[data-mobile="list"] td[data-m="title"]').count()).toBeGreaterThan(0);
    }
    if (name === "journal") {
      // Every account name and amount has its own room: no two cells of a row overlap.
      const rows = page.locator(".journal-table tbody tr");
      await expect(rows.nth(3)).toBeVisible();
      for (const row of (await rows.all()).slice(0, 12)) {
        const boxes = (await Promise.all((await row.locator("td").all()).map(td => td.boundingBox()))).filter(
          b => b && b.width > 0,
        ) as { x: number; width: number }[];
        boxes.sort((a, b) => a.x - b.x);
        boxes.forEach((b, i) => {
          if (i) expect(b.x).toBeGreaterThanOrEqual(boxes[i - 1]!.x + boxes[i - 1]!.width - 1);
        });
      }
    }
    if (name === "entry")
      for (const figure of await page.locator(".tt > strong").all())
        expect(await figure.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    for (const seg of await page.locator(".segmented").all()) {
      const h = await seg.evaluate(el => el.getBoundingClientRect().height);
      expect(h).toBeLessThan(60); // one line, never wrapped
    }
  });
}

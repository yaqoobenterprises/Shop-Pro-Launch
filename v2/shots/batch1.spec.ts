// Release 4 and 5: unfinished forms, purchase boxes on a phone, and the message above the New entry bar.
import { test, expect } from "@playwright/test";
import { check } from "./look";
test.beforeEach(async ({ page }) => {
  page.setDefaultTimeout(10000);
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false }),
  );
  await page.clock.install({ time: new Date("2026-12-20T10:30:00Z") });
});
for (const [width, height] of [
  [320, 640],
  [390, 844],
  [1366, 768],
] as const) {
  test(`an unfinished entry is back and says so at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/dev/shell?daily=1&screen=entry&kind=expense");
    await page.getByLabel("Amount", { exact: true }).fill("1550");
    const go = (path: string) =>
      page.evaluate(to => {
        history.pushState(null, "", to);
        dispatchEvent(new PopStateEvent("popstate"));
      }, path);
    await go("/people");
    await expect(page.getByRole("heading", { name: "People", exact: true })).toBeVisible();
    await go("/entry");
    await expect(page.getByText("This entry was not posted yet")).toBeVisible();
    await expect(page.getByLabel("Amount", { exact: true })).toHaveValue("1550");
    await check(page, `unfinished-${width}`);
    await page.getByRole("button", { name: "Start fresh" }).click();
    await expect(page.getByLabel("Amount", { exact: true })).toHaveValue("");
  });
  test(`a purchase says what each box is at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/dev/shell?daily=1&screen=entry&kind=purchase");
    await page.getByLabel("Quantity 1").fill("12");
    await page.getByLabel("Total 1").fill("1000");
    for (const label of ["Quantity", "Unit cost", "Row total"])
      await expect(page.getByText(label, { exact: true }).filter({ visible: true })).toHaveCount(1);
    await check(page, `purchase-${width}`);
  });
}
for (const width of [320, 390])
  test(`a saved message stands above the New entry bar at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/dev/shell?daily=1&screen=people");
    const bar = page.getByRole("button", { name: "New entry", exact: true });
    await bar.click();
    const drawer = page.getByRole("dialog", { name: "New entry" });
    await drawer.getByLabel("Amount", { exact: true }).fill("250");
    await drawer.getByRole("button", { name: "Post entry" }).click();
    await expect(drawer).toBeHidden();
    const message = await page.locator(".toast").first().boundingBox(),
      top = (await bar.boundingBox())!.y;
    expect(message!.y + message!.height).toBeLessThanOrEqual(top);
    await check(page, `message-${width}`);
  });

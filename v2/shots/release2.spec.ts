// Release 2 (27 Dec 2026) in a real browser: the questions before a refund or a payment is saved, and two versions
// of one item side by side, on phones and a laptop. The pictures are kept with the run.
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
  test(`cash below zero is said while typing and asked before saving at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/dev/shell?daily=1&screen=entry&kind=expense");
    await page.getByLabel("Amount", { exact: true }).fill("2845900.50");
    await expect(page.getByText(/^Cash would be/)).toBeVisible();
    await check(page, `cash-form-${width}`);
    await page.getByRole("button", { name: "Post entry" }).click();
    const question = page.getByRole("dialog", { name: "Cash would go below zero" });
    await expect(question.getByRole("button", { name: "Go back" })).toBeVisible();
    // The question takes the keyboard, and a stray Enter does not answer it.
    await expect(question.locator(":focus").or(question.and(page.locator(":focus")))).toBeVisible();
    await expect(question.getByRole("button", { name: "Save anyway" })).not.toBeFocused();
    await check(page, `cash-question-${width}`);
  });
  test(`a return without the sale shows its estimate at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/dev/shell?daily=1&screen=entry&kind=sale&mode=items");
    const choose = async () => {
      await page.getByRole("button", { name: /^Item 1/ }).click();
      await page.getByRole("option").first().click();
    };
    await choose();
    await page.getByRole("button", { name: "Post entry" }).click();
    await expect(page.getByText(/^Sale · Rs/)).toBeVisible();
    // Opening the page again would start with fresh sample books, so the app itself goes to the return form.
    await page.evaluate(() => {
      history.pushState(null, "", "/entry?kind=sale_return&mode=items");
      dispatchEvent(new PopStateEvent("popstate"));
    });
    await expect(page.getByText("Refund from", { exact: true })).toBeVisible();
    await choose();
    await page.getByRole("button", { name: "Post entry" }).click();
    await expect(page.getByRole("dialog", { name: "Take it back without the sale?" })).toBeVisible();
    await check(page, `return-question-${width}`);
  });
  test(`an item changed on two devices shows both values at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/dev/shell?daily=1&screen=crossed-item");
    await page.getByRole("button", { name: "1 not saved" }).click();
    await page.getByRole("button", { name: "Review" }).first().click();
    const review = page.getByRole("dialog", { name: "Not saved" });
    await expect(review.getByRole("row")).toHaveCount(3);
    await check(page, `two-versions-${width}`);
  });
}

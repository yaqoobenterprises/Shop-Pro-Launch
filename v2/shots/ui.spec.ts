import { test, expect } from "@playwright/test";
import axe from "axe-core";
for (const [width, height] of [
  [1366, 768],
  [1920, 1080],
] as const)
  for (const theme of ["light", "dark"] as const) {
    test(`${width} × ${height} ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.addInitScript(
        (value) => localStorage.setItem("shop-pro-theme", value),
        theme,
      );
      await page.goto("/dev/ui");
      await page.evaluate(() => document.fonts.ready);
      await expect(
        page.getByRole("heading", { name: "UI kit", exact: true }),
      ).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      for (const state of [
        "Default",
        "Hover",
        "Focus",
        "Disabled",
        "Loading",
        "Error",
        "Empty",
      ]) {
        await page.getByRole("tab", { name: state, exact: true }).click();
        await page.addScriptTag({ content: axe.source });
        const failures = await page.evaluate(async () => {
          const result = await window.axe.run();
          return result.violations
            .filter((v) => v.impact === "serious" || v.impact === "critical")
            .map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.html) }));
        });
        expect(failures, `${state} accessibility`).toEqual([]);
      }
      await page.getByRole("tab", { name: "Default", exact: true }).click();
      await page.screenshot({
        path: `review/02/ui-${width}-${height}-${theme}.png`,
        fullPage: true,
      });
      // Exercise focus-managed overlays in the real browser as well.
      await page.getByRole("button", { name: "Open 480 drawer" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await page.getByRole("button", { name: "Show 240 rows" }).click();
      await expect(
        page.getByRole("table", { name: "Recent entries" }),
      ).toHaveAttribute("aria-rowcount", "241");
      expect(
        await page
          .getByRole("table", { name: "Recent entries" })
          .locator("tbody tr")
          .count(),
      ).toBeLessThan(60);
      await page.locator(".table-scroll").evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      await expect(page.locator('tr[aria-rowindex="241"]')).toBeVisible();
    });
  }
test("phone layout and interactive overlays", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dev/ui");
  await page.evaluate(() => document.fonts.ready);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await expect(
    page.getByRole("button", { name: "New entry", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Open 480 drawer" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(
    await page
      .getByRole("dialog")
      .evaluate((el) => el.getBoundingClientRect().width),
  ).toBeLessThanOrEqual(390);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("combobox").fill("Kashif");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: /Date: 20 Dec/ }).click();
  await expect(page.getByLabel("Calendar", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
});

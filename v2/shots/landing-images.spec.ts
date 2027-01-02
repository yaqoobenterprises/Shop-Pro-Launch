import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";
/** Regenerates the product screenshots the landing page shows (public/landing/img), from the dev shell's sample shop. */
const screens = [
  ["overview", "daily", "overview"],
  ["quick-entry", "daily", "entry"],
  ["receivables", "books", "receivables"],
  ["balance-sheet", "books", "balance"],
] as const;
test.use({ deviceScaleFactor: 2 });
test.skip(!process.env.LANDING_IMAGES, "Run with LANDING_IMAGES=1 to refresh the landing page screenshots.");
for (const theme of ["light", "dark"] as const)
  for (const [name, set, screen] of screens) {
    test(`landing image ${name} ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.clock.install({ time: new Date("2026-12-20T10:30:00Z") });
      await page.addInitScript(t => localStorage.setItem("shop-pro-theme", t), theme);
      await page.goto(`/dev/shell?${set}=1&screen=${screen}`);
      await expect(page.locator("#page-title")).toBeVisible();
      if (screen === "entry") await page.getByLabel("Amount", { exact: true }).fill("1200+350");
      if (screen === "overview") await expect(page.locator(".kpi").first()).toBeVisible();
      else await page.waitForTimeout(800);
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(700);
      if (screen === "entry") await page.getByLabel("Amount", { exact: true }).blur();
      mkdirSync("review/landing-raw", { recursive: true });
      await page.screenshot({ path: `review/landing-raw/${name}${theme === "dark" ? "-dark" : ""}.png` });
    });
  }

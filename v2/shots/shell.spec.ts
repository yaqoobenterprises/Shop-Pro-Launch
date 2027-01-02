import { test, expect } from "@playwright/test";
import axe from "axe-core";
import { mkdirSync } from "node:fs";
const screens = [
  ["sign-in", "Sign in"],
  ["sign-up", "Create account"],
  ["setup", "Set up your business"],
  ["mfa", "Two-step verification"],
  ["overview", "Overview"],
  ["rejected", "Overview"],
] as const;
for (const [width, height] of [
  [1366, 768],
  [1920, 1080],
] as const)
  for (const theme of ["light", "dark"] as const)
    for (const [screen, title] of screens)
      test(`shell ${screen} ${width} ${theme}`, async ({ page }, info) => {
        await page.setViewportSize({ width, height });
        await page.addInitScript(t => localStorage.setItem("shop-pro-theme", t), theme);
        await page.goto(`/dev/shell?screen=${screen}`);
        await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        if (["overview", "rejected"].includes(screen)) {
          await expect(page.getByRole("button", { name: "Switch business" })).toHaveText(
            "Raza General Store",
          );
          await expect(page.getByRole("link", { name: "Record a sale", exact: true })).toBeVisible();
        }
        if (screen === "rejected") {
          await page.getByRole("button", { name: "2 not saved" }).click();
          await expect(page.getByRole("dialog", { name: "Not saved" })).toBeVisible();
        }
        await page.addScriptTag({ content: axe.source });
        const violations = await page.evaluate(async () =>
          (
            await (window as unknown as { axe: typeof axe }).axe.run(document, {
              runOnly: ["wcag2a", "wcag2aa", "wcag21aa", "best-practice"],
            })
          ).violations.filter(v => v.impact === "serious" || v.impact === "critical"),
        );
        expect(violations.map(v => ({ id: v.id, nodes: v.nodes.map(n => n.target) }))).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
        mkdirSync("review/06", { recursive: true });
        const path = `review/06/shell-${screen}-${width}-${height}-${theme}.png`;
        await page.screenshot({ path, fullPage: true });
        await info.attach(`${screen} ${theme}`, { path, contentType: "image/png" });
      });
test("shell mobile navigation, palette, shortcuts, theme and removal", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dev/shell?screen=overview");
  await expect(page.getByRole("heading", { name: "Overview", exact: true })).toBeVisible();
  for (const label of ["Open navigation", "Search", "Account menu"]) {
    const box = await page.getByRole("button", { name: label, exact: true }).boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(40);
    expect(box!.height).toBeGreaterThanOrEqual(40);
  }
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page
    .getByRole("dialog", { name: "Navigation" })
    .getByRole("link", { name: "Journal", exact: true })
    .click();
  await expect(page.getByRole("heading", { name: "Journal", exact: true })).toBeFocused();
  await expect(page).toHaveTitle("Journal · Shop Pro");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByRole("combobox").fill("Cash in hand");
  await page.getByRole("option", { name: /Cash in hand/ }).click();
  await expect(page).toHaveURL(/\/ledger\?account=/);
  await expect(page.getByRole("heading", { name: "Ledger", exact: true })).toBeFocused();
  await page.keyboard.press("g");
  await page.keyboard.press("p");
  await expect(page).toHaveURL(/\/people$/);
  await page.keyboard.press("?");
  await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
  await page.keyboard.press("n");
  await expect(page).toHaveURL(/\/people$/);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Dark theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Remove books from this computer…" }).click();
  await expect(page.getByRole("button", { name: "Remove and sign out" })).toBeEnabled();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("button", { name: "New entry", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
});

test("phone auth controls and links provide 40 px targets", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dev/shell?screen=sign-in");
  await page.getByRole("heading", { name: "Sign in", exact: true }).waitFor();
  for (const label of ["Show password", "Dark theme"]) {
    const box = await page.getByRole("button", { name: label, exact: true }).boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(40);
    expect(box!.height).toBeGreaterThanOrEqual(40);
  }
  for (const label of ["Forgot password?", "Create account"]) {
    const box = await page.getByRole("link", { name: label, exact: true }).boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(40);
    expect(box!.height).toBeGreaterThanOrEqual(40);
  }
  for (const label of ["Email", "Password"])
    expect((await page.getByLabel(label, { exact: true }).boundingBox())!.height).toBeGreaterThanOrEqual(40);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
});

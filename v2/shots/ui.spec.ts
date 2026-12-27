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
      const themes = page.getByRole("tablist", { name: "Theme", exact: true });
      expect(await themes.getByRole("tab").allTextContents()).toEqual([
        "Light",
        "Dark",
        "System",
      ]);
      await themes
        .getByRole("tab", {
          name: theme === "light" ? "Dark" : "Light",
          exact: true,
        })
        .click();
      await expect(page.locator("html")).toHaveAttribute(
        "data-theme",
        theme === "light" ? "dark" : "light",
      );
      await themes
        .getByRole("tab", {
          name: theme === "light" ? "Light" : "Dark",
          exact: true,
        })
        .click();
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
        const fieldStyles = await page
          .locator(
            '[data-component="Field / Input / Select"] .input, [data-component="Field / Input / Select"] .pick, [data-component="AmountInput"] .input, [data-component="Picker"] .pick, [data-component="DateInput / PeriodPicker"] .pick',
          )
          .evaluateAll((nodes, preview) => {
            const probe = document.createElement("span");
            document.body.append(probe);
            const color = (token: string) => {
              probe.style.color = `var(${token})`;
              return getComputedStyle(probe).color;
            };
            const colors = {
              surface: color("--surface"),
              disabled: color("--surface-2"),
              line: color("--line-strong"),
              hover: color("--ink-3"),
              focus: color("--accent"),
              error: color("--neg"),
              errorBg: color("--neg-soft"),
            };
            probe.remove();
            return nodes.map((node) => {
              const style = getComputedStyle(node),
                disabled = node.matches(":disabled"),
                invalid = node.getAttribute("aria-invalid") === "true";
              return {
                width: style.borderTopWidth,
                height: style.height,
                radius: style.borderTopLeftRadius,
                background: style.backgroundColor,
                expectedBackground: disabled
                  ? colors.disabled
                  : invalid
                    ? colors.errorBg
                    : colors.surface,
                border: style.borderTopColor,
                expectedBorder: disabled
                  ? colors.line
                  : invalid
                    ? colors.error
                    : preview === "Focus"
                      ? colors.focus
                      : preview === "Hover"
                        ? colors.hover
                        : colors.line,
                disabled,
                invalid,
                foreground: style.color,
                expectedForeground: colors.hover,
                outline: style.outlineStyle,
                ring: style.boxShadow,
              };
            });
          }, state);
        expect(fieldStyles).toHaveLength(7);
        for (const style of fieldStyles) {
          expect(style.width).toBe("1px");
          expect(style.height).toBe("36px");
          expect(style.radius).toBe("8px");
          expect(style.background).toBe(style.expectedBackground);
          expect(style.border).toBe(style.expectedBorder);
          if (state === "Error") expect(style.invalid).toBe(true);
          if (state === "Disabled") expect(style.disabled).toBe(true);
          if (style.disabled)
            expect(style.foreground).toBe(style.expectedForeground);
          // Focus is the field's own green border plus a 3px soft ring, never an outline outside it.
          if (state === "Focus") {
            expect(style.outline).toBe("none");
            expect(style.ring).toMatch(/ 0px 0px 0px 3px$/);
          }
        }
      }
      await page.getByRole("tab", { name: "Default", exact: true }).click();
      expect(await page.locator("select:visible").count()).toBe(0);
      const periodHeader = page.locator("[data-period-header]");
      await expect(
        periodHeader.getByRole("heading", { name: "Daily book" }),
      ).toBeVisible();
      await expect(periodHeader.getByRole("button")).toHaveClass(/secondary/);
      await page.screenshot({
        path: `review/06/ui-${width}-${height}-${theme}.png`,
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
      // The list scrolls with the page, so its last rows are at the page's end.
      await expect(async () => {
        await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
        await expect(page.locator('tr[aria-rowindex="241"]')).toBeVisible({ timeout: 500 });
      }).toPass({ timeout: 10000 });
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
  const select = page
    .locator('[data-component="Field / Input / Select"]')
    .getByRole("combobox");
  await select.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("listbox")).toBeVisible();
  await expect(
    page.getByRole("option", { name: "Sale", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("End");
  await expect(
    page.getByRole("option", { name: "Expense", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(select).toContainText("Expense");
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("combobox").fill("Kashif");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: /Date: 20 Dec/ }).click();
  await expect(page.getByLabel("Calendar", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
});

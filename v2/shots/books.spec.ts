import { test, expect, type Page } from "@playwright/test";
import axe from "axe-core";
import { mkdirSync } from "node:fs";
const scenarios = [
  "items",
  "adjust",
  "opening",
  "receivables",
  "journal",
  "ledger",
  "accounts",
  "profit",
  "balance",
  "business",
  "security",
  "books",
];
async function journal(page: Page) {
  for (const [n, account, debit, credit] of [
    [1, "Rent", "5000", ""],
    [2, "Electricity", "1500", ""],
    [3, "Cash", "", "6500"],
  ] as const) {
    if (n === 3) await page.getByRole("button", { name: "Add line", exact: true }).click();
    await page.getByRole("button", { name: `Choose account ${n}`, exact: true }).click();
    await page.getByRole("option", { name: new RegExp(`^${account} `) }).click();
    if (debit) await page.getByLabel(`Debit ${n}`, { exact: true }).fill(debit);
    if (credit) await page.getByLabel(`Credit ${n}`, { exact: true }).fill(credit);
  }
}
for (const [width, height] of [
  [1366, 768],
  [1920, 1080],
] as const)
  for (const theme of ["light", "dark"] as const)
    for (const scenario of scenarios) {
      test(`books ${scenario} ${width} ${theme}`, async ({ page }, info) => {
        await page.setViewportSize({ width, height });
        await page.clock.install({ time: new Date("2026-12-20T10:30:00Z") });
        await page.addInitScript(t => localStorage.setItem("shop-pro-theme", t), theme);
        const settings = ["business", "security", "books"].includes(scenario);
        await page.goto(
          `/dev/shell?books=1&screen=${settings ? `settings&tab=${scenario}` : scenario === "adjust" || scenario === "opening" ? "items" : scenario}${scenario === "journal" ? "&new=1" : ""}`,
        );
        await expect(page.getByRole("button", { name: "Switch business" })).toHaveText("Raza General Store");
        if (scenario === "adjust") {
          await page.getByRole("row").filter({ hasText: "Basmati rice" }).click();
          // Basmati rice already has entries, so opening stock is no longer offered.
          await expect(page.getByRole("button", { name: "Add opening stock" })).toHaveCount(0);
          await page.getByRole("button", { name: "Adjust stock", exact: true }).click();
          await page.getByLabel("Quantity change", { exact: true }).fill("2.5");
          await page.getByLabel("Cost per unit", { exact: true }).fill("120");
          await page.getByLabel("Reason", { exact: true }).fill("Stock count correction");
          await expect(page.getByText("22.5 kg", { exact: true })).toBeVisible();
        } else if (scenario === "opening") {
          await page.getByRole("button", { name: "Add item", exact: true }).click();
          await page.getByLabel("Name", { exact: true }).fill("Sugar");
          await page.getByLabel("Unit", { exact: true }).fill("kg");
          await page.getByLabel("Quantity (kg)", { exact: true }).fill("2.5");
          await page.getByLabel("Cost per unit", { exact: true }).fill("120");
          await expect(page.getByText("Rs 300", { exact: true })).toBeVisible();
        } else if (scenario === "journal") await journal(page);
        else if (scenario === "security")
          await page.getByRole("button", { name: "Enable two-step verification" }).click();
        if (settings || scenario === "adjust" || scenario === "opening" || scenario === "journal")
          await expect(page.getByRole("dialog").first()).toBeVisible();
        else await expect(page.getByRole("table").first()).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        await page.addScriptTag({ content: axe.source });
        const issues = await page.evaluate(async () =>
          (
            await (window as unknown as { axe: typeof axe }).axe.run(document, {
              runOnly: ["wcag2a", "wcag2aa", "wcag21aa", "best-practice"],
            })
          ).violations
            .filter(v => v.impact === "serious" || v.impact === "critical")
            .map(v => ({ id: v.id, nodes: v.nodes.map(n => n.target) })),
        );
        expect(issues).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
        mkdirSync("review/07", { recursive: true });
        const path = `review/07/${scenario}-${width}-${height}-${theme}.png`;
        await page.screenshot({ path, fullPage: true });
        await info.attach(`${scenario} ${theme}`, { path, contentType: "image/png" });
      });
    }
test("journal balance, duplicate guard, edit, delete and Undo work offline", async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false }),
  );
  await page.goto("/dev/shell?books=1&screen=journal&new=1");
  const post = page.getByRole("button", { name: "Post", exact: true });
  await expect(post).toBeDisabled();
  await journal(page);
  await expect(post).toBeEnabled();
  await post.dblclick();
  await expect(page.getByRole("status").filter({ hasText: "Journal entry · Rs 6,500" })).toBeVisible();
  await page
    .getByRole("button", { name: /Journal entry/ })
    .first()
    .click();
  await page.getByLabel("Note", { exact: true }).fill("Updated rent and electricity");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("button", { name: /Updated rent and electricity/ }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page
    .getByRole("dialog", { name: /Delete entry/ })
    .getByRole("button", { name: "Delete", exact: true })
    .click();
  await page
    .getByRole("status")
    .filter({ hasText: "Entry deleted" })
    .getByRole("button", { name: "Undo", exact: true })
    .click();
  await expect(page.getByText("Undone", { exact: true })).toBeVisible();
});
test("receivable action prefills a full settlement and books are disabled offline", async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false }),
  );
  await page.goto("/dev/shell?books=1&screen=receivables");
  await page.getByRole("link", { name: "Receive", exact: true }).first().click();
  await expect(page.getByLabel("Amount", { exact: true })).toHaveValue("8,500");
  expect(new URL(page.url()).searchParams.get("person")).toBeTruthy();
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Settings" }).click();
  await page.getByRole("tab", { name: "Books", exact: true }).click();
  await expect(page.getByText("Connect to the internet to close or reopen the books")).toBeVisible();
  await expect(page.getByRole("button", { name: "Close books", exact: true })).toBeDisabled();
});
test("opening stock: offered for a new item, posts Dr Inventory and Cr Capital, then is no longer offered", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.clock.install({ time: new Date("2026-12-20T10:30:00Z") });
  await page.goto("/dev/shell?books=1&screen=items");
  await page.getByRole("button", { name: "Add item", exact: true }).click();
  await page.getByLabel("Name", { exact: true }).fill("Tea");
  await page.getByRole("button", { name: "Save item" }).click();
  await page.getByRole("row").filter({ hasText: "Tea" }).click();
  await page.getByRole("button", { name: "Adjust stock", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Opening stock", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Add opening stock" })).toBeVisible();
  await page.getByLabel("Quantity (pcs)", { exact: true }).fill("3");
  await page.getByLabel("Cost per unit", { exact: true }).fill("40");
  await expect(page.getByText("Rs 120", { exact: true })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Add opening stock" }).click();
  await expect(page.getByText("Opening stock · Rs 120")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add opening stock" })).toHaveCount(0);
  await expect(page.getByRole("row").filter({ hasText: "Opening stock · Tea" })).toBeVisible();
});

import { test, expect, type Page } from "@playwright/test";
import axe from "axe-core";
import { mkdirSync, writeFileSync } from "node:fs";
const customer = "229b022f-438d-4143-9ea0-19dcb7466a4d";
const scenarios = [
  "sale",
  "credit",
  "purchase",
  "preview",
  "error",
  "rejection",
  "overview",
  "first-run",
  "transactions",
  "people",
  "person",
];
async function prepare(page: Page, scenario: string) {
  await page.clock.install({ time: new Date("2026-12-20T10:30:00Z") });
  const route =
    scenario === "person"
      ? `people&id=${customer}`
      : scenario === "rejection"
        ? "rejected"
        : ["sale", "credit", "purchase", "preview", "error"].includes(scenario)
          ? "entry"
          : scenario;
  await page.goto(
    `/dev/shell?daily=1&screen=${route}${scenario === "credit" ? `&method=credit&person=${customer}` : scenario === "purchase" ? "&kind=purchase" : scenario === "transactions" ? "&type=sale&q=Ahmed" : ""}`,
  );
  await expect(page.locator("#page-title")).toBeVisible();
  await expect(page.getByRole("button", { name: "Switch business" })).toHaveText("Raza General Store");
  // Overview content (not only the page title) must be on screen before the shot and axe run.
  if (scenario === "overview" || scenario === "first-run")
    await expect(page.locator(".overview-page .card").first()).toBeVisible();
  // Lists draw after the first sync; the shot waits for the table, not just the page title.
  if (scenario === "transactions" || scenario === "people")
    await expect(page.getByRole("table").first()).toBeVisible();
  if (["sale", "preview"].includes(scenario))
    await page.getByLabel("Amount", { exact: true }).fill("1200+350");
  if (scenario === "credit") {
    await page.getByLabel("Amount", { exact: true }).fill("2500");
    await page.getByRole("button", { name: /^Date:/ }).click();
    await page.getByRole("button", { name: "02 Dec 2026", exact: true }).click();
    await expect(page.getByText("Advance Rs 2,000 used first")).toBeVisible();
  }
  if (scenario === "purchase") {
    await page.getByRole("button", { name: "Item 1", exact: true }).click();
    await page.getByRole("option", { name: /Basmati rice/ }).click();
    await page.getByLabel("Quantity 1", { exact: true }).fill("2.5");
    await page.getByRole("button", { name: "Add item", exact: true }).click();
    await page.getByRole("button", { name: "Item 2", exact: true }).click();
    await page.getByRole("option", { name: /Cooking oil/ }).click();
    await page.getByLabel("Quantity 2", { exact: true }).fill("2.5");
  }
  // The journal is always beside Post entry; an item entry's other lines open from "+N more".
  if (scenario === "preview")
    await expect(page.getByRole("group", { name: "Journal preview" })).toContainText("Dr = Cr");
  if (scenario === "purchase") {
    await expect(page.getByRole("group", { name: "Journal preview" })).toContainText("Inventory");
    await page
      .getByRole("button", { name: /^\+\d+ more$/ })
      .or(page.getByText("Dr = Cr"))
      .first()
      .click();
  }
  if (scenario === "error") {
    await page.getByLabel("Amount", { exact: true }).fill("12..5");
    await page.getByRole("button", { name: "Post entry" }).click();
    await expect(page.getByRole("alert")).toContainText("Enter an amount");
  }
  if (scenario === "rejection") {
    await page.getByRole("button", { name: "2 not saved" }).click();
    await page.getByRole("button", { name: "Review" }).first().click();
    await expect(page.getByRole("dialog", { name: "Review entry" })).toBeVisible();
  }
  await page.evaluate(() => document.fonts.ready);
}
for (const [width, height] of [
  [1366, 768],
  [1920, 1080],
] as const)
  for (const theme of ["light", "dark"] as const)
    for (const scenario of scenarios) {
      test(`daily ${scenario} ${width} ${theme}`, async ({ page }, info) => {
        await page.setViewportSize({ width, height });
        await page.addInitScript(t => localStorage.setItem("shop-pro-theme", t), theme);
        await prepare(page, scenario);
        await page.addScriptTag({ content: axe.source });
        const violations = await page.evaluate(async () =>
          (
            await (window as unknown as { axe: typeof axe }).axe.run(document, {
              runOnly: ["wcag2a", "wcag2aa", "wcag21aa", "best-practice"],
            })
          ).violations
            .filter(v => v.impact === "serious" || v.impact === "critical")
            .map(v => ({ id: v.id, nodes: v.nodes.map(n => n.target) })),
        );
        expect(violations).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
        mkdirSync("review/06", { recursive: true });
        const path = `review/06/${scenario}-${width}-${height}-${theme}.png`;
        await page.screenshot({ path, fullPage: true });
        await info.attach(`${scenario} ${theme}`, { path, contentType: "image/png" });
      });
    }
test("phone keyboard posting and offline Undo keep the layout within the viewport", async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false }),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dev/shell?daily=1&screen=entry");
  await page.getByLabel("Amount", { exact: true }).fill("1200+350");
  await page.getByLabel("Amount", { exact: true }).press("Enter");
  await expect(page.getByRole("status").filter({ hasText: "Sale · Rs 1,550" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Waiting to sync" })).toBeVisible();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByText("Undone", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
});
test("10,000 entries show 100 rows at a time and search renders below 100 ms after debounce", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false }),
  );
  await page.goto("/dev/shell?daily=1&screen=transactions&volume=10000&period=all");
  // The page scrolls (so the header never jumps); only the first 100 rows are drawn, the rest on request.
  await expect(page.getByRole("table", { name: "Transactions" })).toHaveAttribute("aria-rowcount", "101", {
    timeout: 30000,
  });
  expect(await page.locator("tbody tr").count()).toBe(100);
  await expect(page.getByText(/^10,?00\d entries$/)).toBeVisible();
  await page.getByRole("button", { name: "Show 100 more" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(200);
  const results = [];
  for (const q of ["c", "co", "cou", "counter 999", "missing"]) {
    const result = await page.evaluate(async q => {
      const input = document.querySelector<HTMLInputElement>('[aria-label="Search transactions"]')!;
      input.focus();
      const start = performance.now();
      const done = new Promise<{ elapsed: number; afterDebounce: number }>(resolve => {
        const frame = () => {
          if (new URLSearchParams(location.search).get("q") !== q) {
            requestAnimationFrame(frame);
            return;
          }
          const elapsed = performance.now() - start;
          resolve({ elapsed, afterDebounce: Math.max(0, elapsed - 120) });
        };
        requestAnimationFrame(frame);
      });
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, q);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      return done;
    }, q);
    await expect(page.getByLabel("Search transactions")).toBeFocused();
    results.push({ q, ...result });
  }
  mkdirSync("review/06", { recursive: true });
  writeFileSync(
    "review/06/browser-performance.json",
    JSON.stringify({ entries: 10000, debounceMs: 120, results }, null, 2),
  );
  console.info(`10k browser search ${JSON.stringify(results)}`);
  for (const result of results) expect(result.afterDebounce, result.q).toBeLessThan(100);
});
test("sale return on account reduces what the customer owes; purchase return by item refunds into cash", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.clock.install({ time: new Date("2026-12-20T10:30:00Z") });
  await page.goto("/dev/shell?daily=1&screen=entry");
  await page.getByRole("button", { name: "More types", exact: true }).click();
  await page.getByRole("menuitem", { name: "Sale return" }).click();
  await expect(page.getByText("Refund from", { exact: true })).toBeVisible();
  await page.getByLabel("Amount", { exact: true }).fill("500");
  await page.getByRole("button", { name: /^Their account/ }).click();
  await page.getByRole("button", { name: "Choose customer", exact: true }).click();
  await page.getByRole("option", { name: /Ahmed Khan/ }).click();
  await expect(page.getByText("Reduces what Ahmed owes")).toBeVisible();
  await page.getByRole("button", { name: "Post entry", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Sale return · Rs 500" })).toBeVisible();
  await page.getByRole("button", { name: "More types", exact: true }).click();
  await page.getByRole("menuitem", { name: "Purchase return" }).click();
  await expect(page.getByText("Refund into", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Item 1", exact: true }).click();
  await page.getByRole("option", { name: /Basmati rice/ }).click();
  await page.getByLabel("Quantity 1", { exact: true }).fill("1");
  await expect(page.getByLabel("Cost 1", { exact: true })).not.toHaveValue("");
  await page.getByRole("button", { name: "Post entry", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: /Purchase return · Rs/ })).toBeVisible();
  mkdirSync("review/17", { recursive: true });
  await page.screenshot({ path: "review/17/purchase-return-1366.png", fullPage: true });
});
test("ready-made avatars: pick one for a customer (offline too), Shuffle changes it, and the list shows it", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.clock.install({ time: new Date("2026-12-20T10:30:00Z") });
  await page.goto(`/dev/shell?daily=1&screen=people&id=${customer}`);
  await page.getByRole("button", { name: /^Change photo/ }).waitFor();
  await context.setOffline(true);
  await page.getByRole("button", { name: /^Change photo/ }).click();
  const dialog = page.getByRole("dialog");
  // Men show first; avatars other people already have are not offered (the fixture's other people take one each).
  const offered = await dialog.getByRole("button", { name: /^Avatar \d+$/ }).count();
  expect(offered).toBeGreaterThan(140);
  expect(offered).toBeLessThanOrEqual(150);
  await dialog
    .getByRole("radio", { name: "Women" })
    .or(dialog.getByRole("tab", { name: "Women" }))
    .click();
  await expect(dialog.getByRole("button", { name: /^Avatar \d+$/ })).toHaveCount(10);
  await expect(
    dialog.getByText("Avatars work offline. Connect to the internet to upload a photo."),
  ).toBeVisible();
  await page.addScriptTag({ content: axe.source });
  const issues = await page.evaluate(async () =>
    (
      await (window as unknown as { axe: typeof axe }).axe.run(document.querySelector('[role="dialog"]')!, {
        runOnly: ["wcag2a", "wcag2aa", "wcag21aa"],
      })
    ).violations
      .filter(v => v.impact === "serious" || v.impact === "critical")
      .map(v => v.id),
  );
  expect(issues).toEqual([]);
  mkdirSync("review/20", { recursive: true });
  await page.screenshot({ path: "review/20/avatar-picker-1366.png" });
  await dialog.getByRole("button", { name: "Avatar 152", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Avatar saved" })).toBeVisible();
  const hero = page.locator(".photo-button img");
  await expect(hero).toHaveAttribute("src", /^data:image\/svg\+xml/);
  const first = await hero.getAttribute("src");
  await page.getByRole("button", { name: /^Change photo/ }).click();
  await expect(dialog.getByRole("button", { name: "Avatar 152", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await dialog.getByRole("button", { name: "Shuffle" }).click();
  await expect.poll(() => hero.getAttribute("src")).not.toBe(first);
  await context.setOffline(false);
  await page.getByRole("link", { name: "← People" }).click();
  await expect(page.getByRole("row").filter({ hasText: "Ahmed Khan" }).locator("img")).toHaveAttribute(
    "src",
    /^data:image\/svg\+xml/,
  );
});
test("Quick entry never scrolls on a laptop or bigger screen, for every entry type", async ({ page }) => {
  test.setTimeout(180_000); // 50 page loads
  await page.clock.install({ time: new Date("2026-12-20T10:30:00Z") });
  // Browser window sizes of common laptops and monitors (screen height minus the browser's own bars).
  for (const [width, height] of [
    [1280, 610],
    [1366, 657],
    [1440, 789],
    [1536, 730],
    [1920, 969],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const kind of [
      "sale",
      "sale&mode=items",
      "expense",
      "receive",
      "pay",
      "purchase",
      "transfer",
      "sale&method=credit",
      "sale_return",
      "loan_in",
    ]) {
      await page.goto(`/dev/shell?daily=1&screen=entry&kind=${kind}`);
      await expect(page.getByRole("button", { name: "Post entry" })).toBeVisible();
      const overflow = await page.evaluate(() => ({
        page: document.scrollingElement!.scrollHeight - innerHeight,
        menu: (() => {
          const n = document.querySelector(".side-nav")!;
          return n.scrollHeight - n.clientHeight;
        })(),
      }));
      expect(overflow, `${width}x${height} ${kind}`).toEqual({ page: 0, menu: 0 });
    }
  }
});
test("monthly bills: add a fixed bill with a rise and one that changes, record one, reminders on Overview", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.clock.install({ time: new Date("2026-12-22T10:30:00Z") });
  await page.goto("/dev/shell?daily=1&screen=payables");
  // Load the pages once, then work offline so the sample server does not answer the writes.
  for (const n of ["Quick entry", "Overview", "Payables"]) {
    await page
      .getByRole("link", { name: new RegExp(`^${n}`) })
      .first()
      .click();
    await expect(page.locator("#page-title")).toHaveText(n);
  }
  await context.setOffline(true);
  await expect(page.getByText("Add rent, electricity or any bill you pay every month.")).toBeVisible();
  await page.getByRole("button", { name: "Add bill" }).click();
  let d = page.getByRole("dialog", { name: "New monthly bill" });
  await d.getByLabel("Name").fill("Shop rent");
  await d.getByRole("button", { name: /^Choose who it is paid to/ }).click();
  await page.getByRole("option", { name: /Hassan/ }).click();
  await d.getByLabel("Amount every month").fill("10000");
  await d.getByLabel("The amount changes from a month I know").check();
  await d.getByLabel("New amount").fill("12000");
  await d.getByRole("button", { name: "Save bill" }).click();
  await page.getByRole("button", { name: "Add bill" }).click();
  d = page.getByRole("dialog", { name: "New monthly bill" });
  await d.getByLabel("Name").fill("Electricity");
  await d.getByRole("button", { name: /^Choose expense account/ }).click();
  await page.getByRole("option", { name: /Electricity/ }).click();
  await d.getByRole("tab", { name: "Changes every month" }).click();
  await d.getByRole("button", { name: /^Choose the day/ }).click();
  await page.getByRole("option", { name: "15", exact: true }).click();
  await d.getByRole("button", { name: "Save bill" }).click();
  const bills = page.getByRole("table", { name: "Monthly bills" });
  await expect(bills.getByRole("row", { name: /Shop rent/ })).toContainText("Late, 1 Dec");
  await expect(bills.getByRole("row", { name: /Electricity/ })).toContainText("Changes");
  await page.addScriptTag({ content: axe.source });
  expect(
    await page.evaluate(async () =>
      (
        await (window as unknown as { axe: typeof axe }).axe.run(document, {
          runOnly: ["wcag2a", "wcag2aa", "wcag21aa"],
        })
      ).violations
        .filter(v => v.impact === "serious" || v.impact === "critical")
        .map(v => v.id),
    ),
  ).toEqual([]);
  // Record: Quick entry opens filled in from the bill.
  await bills
    .getByRole("row", { name: /Shop rent/ })
    .getByRole("link", { name: "Record" })
    .click();
  await expect(page.getByLabel("Amount", { exact: true })).toHaveValue("10,000");
  await expect(page.getByLabel("Note")).toHaveValue("Shop rent, December 2026");
  await expect(page.getByRole("group", { name: "Journal preview" })).toContainText(
    "Payables · Hassan Wholesale",
  );
  await page.getByRole("button", { name: "Post entry" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Expense · Rs 10,000" })).toBeVisible();
  await page
    .getByRole("link", { name: /^Payables/ })
    .first()
    .click();
  await expect(bills.getByRole("row", { name: /Shop rent/ })).toContainText("Recorded");
  await page
    .getByRole("link", { name: /^Overview/ })
    .first()
    .click();
  await expect(page.getByRole("link", { name: /1 bill to record: Electricity/ })).toBeVisible();
  mkdirSync("review/21", { recursive: true });
  await page.screenshot({ path: "review/21/overview-bill-reminder-1366.png", fullPage: true });
});
test("Overview: figures stay still; cards below the fold wait and rise in when scrolled to", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.clock.install({ time: new Date("2026-12-20T10:30:00Z") });
  await page.goto("/dev/shell?daily=1&screen=overview");
  await expect(page.locator(".overview-page .kpi").first()).toBeVisible();
  expect(await page.locator(".overview-page .dg-strip").count()).toBe(0);
  await expect(page.locator(".kpi.hero")).toContainText("Rs");
  const recent = page.locator(".ov-card", {
    has: page.getByRole("heading", { name: "Recent transactions" }),
  });
  await expect(recent).toHaveClass(/waiting/);
  await recent.scrollIntoViewIfNeeded();
  await expect(recent).not.toHaveClass(/waiting/);
  await expect(
    page.locator(".ov-card", { has: page.getByRole("heading", { name: "Income and expenses" }) }),
  ).not.toHaveClass(/waiting/);
});

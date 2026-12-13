import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

async function openDemo(page: Page) {
  // The browser is disposable and the fixture server has no cloud credentials.
  await page.route("**/*", route => new URL(route.request().url()).origin === "http://127.0.0.1:3281"
    ? route.continue() : route.abort());
  await page.goto("/");
  await page.getByRole("button", { name: "Try demo", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Overview", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Current account balance" })).toContainText("Rs 188,500");
}

async function openView(page: Page, name: string, mobile = false) {
  const navigation = page.getByRole("navigation", { name: mobile ? "Mobile navigation" : "Main navigation" });
  const button = navigation.getByRole("button", { name, exact: true });
  if (mobile && !(await button.count())) {
    await navigation.getByRole("button", { name: "More navigation options" }).click();
    await page.getByRole("dialog").getByRole("button", { name, exact: true }).click();
  } else {
    await button.click();
  }
  await expect(page.getByRole("heading", { name, exact: true, level: 1 })).toBeVisible();
}

async function expectWorkspaceFit(page: Page) {
  await expect.poll(() => page.evaluate(() => ({
    horizontal: document.documentElement.scrollWidth - innerWidth,
    vertical: document.documentElement.scrollHeight - innerHeight,
  }))).toEqual({ horizontal: 0, vertical: 0 });
}

test("desktop register maps visible values, filters the same records it exports, and opens a print receipt", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 920 });
  await openDemo(page);
  await page.keyboard.press("Control+k");
  const search = page.getByRole("searchbox", { name: "Search workspace" });
  await expect(search).toBeFocused();
  await search.fill("Entries");
  await search.press("ArrowDown");
  await page.keyboard.press("Enter");

  const row = page.getByRole("row", { name: /sale 18500 led monitor cash/ });
  await expect(row.locator("[data-column=raw_text]")).toBeVisible();
  const inputPadding = await page.getByRole("textbox", { name: "Search entries" }).evaluate(element => parseInt(getComputedStyle(element).paddingInlineStart, 10));
  expect(inputPadding).toBeGreaterThanOrEqual(30);
  await expect(row.locator("[data-column=business_date] time")).toHaveText(/\d{2} [A-Za-z]{3} \d{4}/);
  await expect(row.locator("[data-column=account_name]")).toHaveText("Cash Drawer");
  await expect(row.locator("[data-column=amount_paisa]")).toHaveText("+Rs 18,500");
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await page.getByRole("combobox", { name: "Filter by type" }).click();
  await page.getByRole("option", { name: "Expenses", exact: true }).click();
  await expect(page.getByRole("button", { name: "Filters (1)" })).toBeVisible();
  await expect(row).toHaveCount(0);
  await expect(page.getByRole("row", { name: /chai samosa/ })).toContainText("−Rs 450");

  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV" }).click();
  const file = await (await downloaded).path();
  expect(file).toBeTruthy();
  const contents = await readFile(file!, "utf8");
  expect(contents).toContain("chai samosa 450");
  expect(contents).toContain("450.00");
  expect(contents).not.toContain("sale 18500 led monitor cash");

  await page.getByRole("button", { name: "Reset filters" }).click();
  const opener = row.getByRole("button", { name: /view receipt/i });
  await opener.click();
  const receipt = page.getByRole("dialog", { name: "Entry receipt" });
  await expect(receipt).toContainText("Rs 18,500");
  await expect(receipt).toContainText("Cash Drawer");
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".transaction-receipt-print")).toBeVisible();
  await page.emulateMedia({ media: "screen" });
  await page.keyboard.press("Escape");
  await expect(receipt).toHaveCount(0);
  await expect(opener).toBeFocused();

  await page.getByRole("textbox", { name: "Search entries" }).fill("no match in sample");
  await expect(page.getByText("No matching records", { exact: true })).toBeVisible();
  await expectWorkspaceFit(page);
});

test("360px phone keeps the dock reachable through Cashbook review and the read-only Inventory state", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await openDemo(page);
  await page.getByRole("button", { name: "Switch to dark mode" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await openView(page, "Cashbook", true);
  await expectWorkspaceFit(page);
  const form = page.getByRole("form", { name: "New entry" });
  await expect(page.getByRole("button", { name: "Chat", exact: true })).toHaveCount(0);
  await form.getByRole("combobox", { name: "Category" }).click();
  await page.getByRole("option", { name: "Printing", exact: true }).click();
  await form.getByRole("textbox", { name: "Amount", exact: true }).fill("300");
  await page.getByRole("button", { name: "Review entry", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("300");
  await page.keyboard.press("Escape");
  await openView(page, "Entries", true);
  const entry = page.getByRole("list", { name: "Entries list" }).getByRole("button", { name: /sale 18500 led monitor cash/ });
  await expect(entry).toContainText("Cash Drawer");
  await expect(entry).toContainText("+Rs 18,500");
  await entry.click();
  await expect(page.getByRole("dialog", { name: "Entry receipt" })).toBeVisible();
  await page.keyboard.press("Escape");
  await openView(page, "Inventory", true);
  await expect(page.getByText("Sample records · Sign in to post changes.")).toBeVisible();
  await expect(page.getByRole("button", { name: "New sale" })).toHaveCount(0);
  await page.keyboard.press("Control+Shift+e");
  await expect(form.getByRole("combobox", { name: "Transaction type" })).toHaveText("Expense");
  await expect(form.getByRole("textbox", { name: "Amount", exact: true })).toBeFocused();
  await page.keyboard.press("Control+n");
  const entryType = page.getByRole("dialog", { name: "New entry" });
  await entryType.getByRole("button", { name: "Other income" }).click();
  await expect(form.getByRole("combobox", { name: "Transaction type" })).toHaveText("Income");

  await expectWorkspaceFit(page);
});

test("768px tablet navigation and workspace actions preserve exact values and connection states", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await openDemo(page);
  await openView(page, "Accounts");
  await expect(page.getByRole("region", { name: "Current account balances" })).toContainText("Rs 188,500");
  await page.getByRole("button", { name: "Move money", exact: true }).click();
  const transfer = page.getByRole("dialog", { name: "Move money" });
  await expect(transfer).toBeVisible();
  await transfer.getByRole("textbox", { name: "Amount", exact: true }).fill("20.01");
  await expect(transfer).toContainText(/20\.01/);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", { name: "Reports", exact: true })).toHaveCount(0);
  await openView(page, "Entries");
  await expect(page.getByRole("button", { name: "Export CSV" })).toBeEnabled();
  await openView(page, "LedgerMate");
  await expect(page.getByRole("button", { name: "Retry connection" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Send message" })).toBeDisabled();
  await openView(page, "Settings");
  await expect(page.getByRole("combobox", { name: "Settings section" })).toBeVisible();
  await expectWorkspaceFit(page);
});

test("public deep link loads the product and switches between sign in and account creation", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/workspace");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("The cashbook for your shop");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Back to home" }).click();
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page.getByRole("heading", { name: /create.*account/i })).toBeVisible();
});

test("inventory, party statements and due books use their own routes and show exact scoped documents", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openDemo(page);
  const summary = page.getByRole("region", { name: "Current obligations" });
  await expect(summary).toContainText("Rs 7,480");
  await expect(summary).toContainText("Rs 16,680");
  await summary.getByRole("button", { name: /To collect/ }).click();
  await expect(page.getByRole("heading", { name: "Receivables", exact: true })).toBeVisible();
  await page.getByRole("combobox", { name: "Balance" }).click();
  await page.getByRole("option", { name: "Overdue" }).click();
  await page.getByRole("button", { name: "Open statement for Ali Traders" }).click();
  const balances = page.getByRole("region", { name: "Outstanding balances" });
  await expect(balances).toContainText("Rs 7,480");
  await expect(balances).toContainText("Rs 2,200");
  const statementExport = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV" }).click();
  const statementCSV = await readFile((await (await statementExport).path())!, "utf8");
  expect(statementCSV).toContain("Ali Traders");
  expect(statementCSV).toContain("Opening advance");
  expect(statementCSV).toContain("2200.00");

  await expect(page.getByRole("list", { name: "Sales and opening balances" }).getByRole("listitem")).toHaveCount(2);
  await page.getByRole("list", { name: "Sales and opening balances" }).getByRole("button", { name: "INV-042" }).click();
  const receipt = page.getByRole("dialog");
  await expect(receipt).toContainText("Rs 12,480");
  await expect(receipt).toContainText("Rs 5,000");
  await expect(receipt).toContainText("Rs 7,480");
  await expect(receipt.getByRole("button", { name: "Record receipt" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  await openView(page, "Payables");
  await page.getByRole("button", { name: "Open statement for Metro Paper Supply" }).click();
  await expect(balances).toContainText("Rs 16,680");
  await expect(balances).toContainText("Rs 3,500");
  await expect(page.getByRole("list", { name: "Payments and advances" })).toContainText("Opening advance");
  await openView(page, "Customers");
  const customerSearch = page.getByRole("searchbox", { name: "Search customers" });
  await customerSearch.fill("no known match");
  await expect(page.getByText("No matching contacts.")).toBeVisible();
  await customerSearch.fill("li Tra");
  await page.getByRole("button", { name: "Open statement for Ali Traders" }).click();
  await expect(page.getByRole("heading", { name: "Ali Traders", exact: true })).toBeVisible();
  await expect(balances).toContainText("Rs 7,480");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Switch to dark mode" }).click();
  await openView(page, "Suppliers", true);
  await page.getByRole("button", { name: "Open statement for Metro Paper Supply" }).click();
  await expect(page.getByRole("heading", { name: "Metro Paper Supply", exact: true })).toBeVisible();
  await expect(balances).toContainText("Rs 16,680");
  await expectWorkspaceFit(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openView(page, "Inventory");
  await page.getByRole("button", { name: /View A4 paper/ }).click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Stock movements" })).toBeVisible();
  await expect(page.getByRole("dialog")).toContainText("Document #42");
  await page.keyboard.press("Escape");
  await expectWorkspaceFit(page);
});

test("dense rows keep large amounts and mixed-script descriptions visible across pagination and phone layout", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openDemo(page);
  await page.evaluate(async queuePath => {
    const { enqueueOfflineTransaction } = await import(queuePath);
    const now = new Date();
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
    const rows = Array.from({ length: 28 }, (_, index) => {
      const key = `rebuild-demo-${String(index).padStart(2, "0")}`;
      return {
        id: key, idempotencyKey: key, type: "expense", amountPaisa: index === 0 ? 12345678901234 : 4125,
        categoryId: "cat-util", categoryName: "Utilities", accountId: "demo-acc-cash-1",
        rawText: index === 0 ? "طویل تفصیل · Bulk packaging order for the distribution office" : `Sample stock expense ${index}`,
        note: "Invoice reference and delivery note for a disposable browser fixture",
        businessDate: day, deviceEntryTime: now.toISOString(), createdAt: now.getTime(),
        organizationId: "demo-shop-org-0001", createdBy: "demo-user-0001", createdByName: "Sample owner", status: "queued", attempts: 0,
      };
    });
    for (const row of rows) await enqueueOfflineTransaction(row);
  }, "/src/services/offlineQueue.ts");

  await openView(page, "Entries");
  const amount = page.getByRole("row", { name: /Bulk packaging order/ }).locator("[data-column=amount_paisa]");
  await expect(amount).toHaveText("−Rs 123,456,789,012.34");
  await expect(amount).toBeVisible();
  await expect(page.getByText("Showing 1–25 of 32 records")).toBeVisible();
  await page.getByRole("button", { name: "Next transaction page" }).click();
  await expect(page.getByText("Showing 26–32 of 32 records")).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("textbox", { name: "Search entries" }).fill("Bulk packaging");
  const mobileRow = page.getByRole("list", { name: "Entries list" }).getByRole("button", { name: /Bulk packaging order/ });
  await expect(mobileRow).toContainText("طویل تفصیل");
  await expect(mobileRow).toContainText("−Rs 123,456,789,012.34");
  await expectWorkspaceFit(page);
});

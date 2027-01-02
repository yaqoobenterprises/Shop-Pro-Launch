import { expect, it } from "vitest";
import { chromium } from "@playwright/test";
import { build, preview } from "vite";
import { resolve, sep } from "node:path";
import { readFileSync, writeFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { localSettings, client, id, totp } from "./local";
it("real browser signup, setup with Rs 15,000, sync, sign-out and sign-in keeps the books", async () => {
  const settings = localSettings();
  const outDir = resolve(process.cwd(), ".artifacts/05-live-production");
  if (!outDir.startsWith(resolve(process.cwd()) + sep))
    throw new Error("Local build output must stay in the workspace");
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    await build({
      configFile: false,
      envFile: false,
      logLevel: "error",
      plugins: [react(), tailwindcss()],
      define: {
        "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(settings.url),
        "import.meta.env.VITE_SUPABASE_ANON_KEY": JSON.stringify(settings.anon),
      },
      build: { outDir, emptyOutDir: true, manifest: true },
    });
  } finally {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
  }
  const manifest = JSON.parse(readFileSync(resolve(outDir, ".vite/manifest.json"), "utf8"));
  expect(Object.keys(manifest).some(path => path.startsWith("src/dev/"))).toBe(false);
  const server = await preview({
    configFile: false,
    preview: { host: "127.0.0.1", port: 0, strictPort: true },
    build: { outDir },
  });
  const address = server.httpServer!.address();
  if (!address || typeof address === "string") throw new Error("Local browser server did not start");
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage(),
    email = `shell-${id()}@example.test`,
    password = `Local-${id()}-A1!`,
    business = `Browser shop ${id()}`;
  try {
    await page.goto(`http://127.0.0.1:${address.port}/sign-up`);
    await page.getByLabel("Name", { exact: true }).fill("Browser owner");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Create account", exact: true }).click();
    await page.getByRole("heading", { name: "Set up your business", exact: true }).waitFor();
    expect(await page.getByLabel("Your name", { exact: true }).inputValue()).toBe("Browser owner");
    await page.getByLabel("Business name", { exact: true }).fill(business);
    await page.getByLabel("Cash in hand", { exact: true }).fill("15,000");
    await page.getByRole("button", { name: "Open my books", exact: true }).click();
    await page.getByRole("heading", { name: "Overview", exact: true }).waitFor();
    await page
      .getByRole("button", { name: "Switch business", exact: true })
      .filter({ hasText: business })
      .waitFor();
    await page
      .getByRole("complementary", { name: "Workspace" })
      .getByText("Synced", { exact: true })
      .waitFor();
    const actor = client(settings);
    const login = await actor.auth.signInWithPassword({ email, password });
    if (login.error) throw new Error(`Local browser actor sign-in failed: ${login.error.code}`);
    const orgs = await actor.from("organizations").select("id").eq("name", business);
    expect(orgs.error).toBeNull();
    expect(orgs.data).toHaveLength(1);
    const balance = await actor.rpc("account_balances", { p_org: orgs.data![0]!.id, p_to: "2099-12-31" });
    expect(balance.error).toBeNull();
    const rows = balance.data as { code: number; debit: number; credit: number; balance: number }[];
    expect(rows.find(a => a.code === 1000)?.balance).toBe(1500000);
    expect(rows.find(a => a.code === 3000)?.balance).toBe(1500000);
    const entries = await actor.from("entries").select("id,kind,amount").eq("org_id", orgs.data![0]!.id);
    expect(entries.data).toHaveLength(1);
    expect(entries.data![0]).toMatchObject({ kind: "opening", amount: 1500000 });
    // Task 06: actual production form → outbox → local Supabase → reports → Undo.
    await page
      .getByRole("complementary", { name: "Workspace" })
      .getByRole("button", { name: "New entry", exact: true })
      .click();
    await page.getByLabel("Amount", { exact: true }).fill("1200+350");
    await page.getByRole("button", { name: "Post entry", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "Sale · Rs 1,550" }).waitFor();
    await page
      .getByRole("complementary", { name: "Workspace" })
      .getByRole("link", { name: "Overview", exact: true })
      .click();
    await page
      .locator(".kpi")
      .filter({ has: page.getByRole("heading", { name: "Income", exact: true }) })
      .getByRole("img", { name: "Rs 1,550", exact: true })
      .waitFor();
    await page
      .getByRole("complementary", { name: "Workspace" })
      .getByText("Synced", { exact: true })
      .waitFor();
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    // With its only sale undone, the shop is back to the first-run checklist.
    await page.getByRole("heading", { name: "Your books are ready", exact: true }).waitFor();
    await page
      .getByRole("complementary", { name: "Workspace" })
      .getByText("Synced", { exact: true })
      .waitFor();
    const pulled = await actor.rpc("pull_changes", { p_org: orgs.data![0]!.id, p_after: 0, p_limit: 500 });
    expect(pulled.error).toBeNull();
    const pulledEntries = (
      pulled.data as {
        entries: { kind: string; amount: number; deleted_at: string | null; lines: unknown[] }[];
      }
    ).entries;
    const undone = pulledEntries.find(e => e.kind === "sale");
    expect(undone).toMatchObject({ amount: 155000, lines: [] });
    expect(undone?.deleted_at).toBeTruthy();
    const serverProfit = await actor.rpc("profit_and_loss", {
      p_org: orgs.data![0]!.id,
      p_from: "2000-01-01",
      p_to: "2099-12-31",
    });
    expect(serverProfit.error).toBeNull();
    expect((serverProfit.data as { amount: number }[]).every(r => r.amount === 0)).toBe(true);
    // Task 07: production Settings enrollment, persisted profile/business and AAL2 login.
    await page.getByRole("button", { name: "Account menu", exact: true }).click();
    await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
    await page.getByLabel("Your name", { exact: true }).fill("Books owner");
    await page.getByRole("button", { name: "Save profile", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "Profile saved" }).waitFor();
    await page.getByRole("tab", { name: "Business", exact: true }).click();
    await page.getByLabel("Business phone", { exact: true }).fill("0300 1234567");
    await page.getByRole("button", { name: "Save business", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "Business saved" }).waitFor();
    await page
      .getByRole("dialog", { name: "Settings", exact: true })
      .getByRole("button", { name: "Close", exact: true })
      .click();
    await page
      .getByRole("complementary", { name: "Workspace" })
      .getByText("Synced", { exact: true })
      .waitFor();
    const profile = await actor.from("profiles").select("name").eq("user_id", login.data.user!.id).single();
    expect(profile.data?.name).toBe("Books owner");
    const savedBusiness = await actor
      .from("organizations")
      .select("phone")
      .eq("id", orgs.data![0]!.id)
      .single();
    expect(savedBusiness.data?.phone).toBe("0300 1234567");
    await page.getByRole("button", { name: "Account menu", exact: true }).click();
    await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
    await page.getByRole("tab", { name: "Security", exact: true }).click();
    await page.getByRole("button", { name: "Enable two-step verification", exact: true }).click();
    const secret = await page.getByLabel("Authenticator secret", { exact: true }).inputValue();
    await page.getByRole("img", { name: "Authenticator QR code", exact: true }).waitFor();
    await page.getByLabel("Verification code", { exact: true }).fill(totp(secret));
    await page.getByRole("button", { name: "Verify code", exact: true }).click();
    await page.getByText("Two-step verification is enabled", { exact: true }).waitFor();
    await page
      .getByRole("dialog", { name: "Settings", exact: true })
      .getByRole("button", { name: "Close", exact: true })
      .click();
    await page.getByRole("button", { name: "Account menu", exact: true }).click();
    await page.getByRole("menuitem", { name: "Sign out", exact: true }).click();
    await page.getByRole("heading", { name: "Sign in", exact: true }).waitFor();
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByRole("heading", { name: "Two-step verification", exact: true }).waitFor();
    await page.getByLabel("6-digit code", { exact: true }).fill(totp(secret));
    await page.getByRole("heading", { name: "Overview", exact: true }).waitFor();
    await page
      .getByRole("button", { name: "Switch business", exact: true })
      .filter({ hasText: business })
      .waitFor();
    await page
      .getByRole("complementary", { name: "Workspace" })
      .getByText("Synced", { exact: true })
      .waitFor();
    // Reload recovers the same remembered local books before the cloud refresh.
    await page.reload();
    await page
      .getByRole("button", { name: "Switch business", exact: true })
      .filter({ hasText: business })
      .waitFor();
    expect(await page.getByRole("heading", { name: "Overview", exact: true }).count()).toBe(1);
    await page
      .getByRole("complementary", { name: "Workspace" })
      .getByText("Synced", { exact: true })
      .waitFor();
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    });
    // Measure actual production route first paint, excluding Playwright's own
    // actionability waits. The screenshot runtime is deliberately development-only.
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    const timings = [];
    for (const [path, title] of [
      ["transactions", "Transactions"],
      ["people", "People"],
      ["journal", "Journal"],
      ["ledger", "Ledger"],
      ["overview", "Overview"],
    ]) {
      const ms = await page.evaluate(
        async ({ path, title }) =>
          new Promise<number>(resolve => {
            const start = performance.now();
            const observer = new MutationObserver(() => {
              if (document.getElementById("page-title")?.textContent === title) {
                observer.disconnect();
                requestAnimationFrame(() => resolve(performance.now() - start));
              }
            });
            observer.observe(document.body, { subtree: true, childList: true, characterData: true });
            document.querySelector<HTMLAnchorElement>(`aside a[href="/${path}"]`)!.click();
          }),
        { path, title },
      );
      timings.push({ path, milliseconds: Math.round(ms * 10) / 10 });
    }
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    writeFileSync(".artifacts/05-navigation-timings.json", JSON.stringify({ cpuRate: 4, timings }, null, 2));
    console.info(`Production route first paint, 4x CPU: ${JSON.stringify(timings)}`);
    for (const result of timings) expect(result.milliseconds).toBeLessThanOrEqual(100);
  } finally {
    await context.close();
    await browser.close();
    await new Promise<void>((resolve, reject) =>
      server.httpServer.close(error => (error ? reject(error) : resolve())),
    );
  }
}, 180000);

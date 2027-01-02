import { test, expect, chromium, type Browser } from "@playwright/test";
import { build, preview, type PreviewServer } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { serviceWorker } from "../src/sw/plugin";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import config from "../vercel.json" with { type: "json" };
import fixture from "../src/dev/shell-fixture.json" with { type: "json" };

let server: PreviewServer,
  browser: Browser,
  origin: string,
  legacyWorker = true,
  swVariant = "",
  outDir = "",
  cacheName = "";
const spa = config.rewrites.find(rule => rule.destination === "/index.html")!;
const matches = (source: string, path: string) => new RegExp(`^${source}$`).test(path);
const headers = (path: string) =>
  Object.fromEntries(
    config.headers
      .filter(rule => matches(rule.source, path))
      .flatMap(rule => rule.headers.map(header => [header.key.toLowerCase(), header.value])),
  );
test.beforeAll(async () => {
  outDir = resolve(".artifacts/08-production");
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    await build({
      configFile: false,
      envFile: false,
      logLevel: "error",
      plugins: [react(), tailwindcss(), serviceWorker()],
      define: {
        "import.meta.env.VITE_SUPABASE_URL": JSON.stringify("https://iqbkrcgntlaphsjxwtnn.supabase.co"),
        "import.meta.env.VITE_SUPABASE_ANON_KEY": JSON.stringify("sb_publishable_local_test_only"),
      },
      build: { outDir, emptyOutDir: true },
    });
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
  server = await preview({
    configFile: false,
    envFile: false,
    build: { outDir },
    preview: { host: "127.0.0.1", port: 0, strictPort: true },
    plugins: [
      {
        name: "test-vercel-headers",
        configurePreviewServer(previewServer) {
          previewServer.middlewares.use((req, res, next) => {
            const path = new URL(req.url!, "http://localhost").pathname;
            const policy = headers(path),
              setHeader = res.setHeader;
            // Preview's static/HTML handlers otherwise overwrite Cache-Control.
            res.setHeader = function (name, value) {
              return setHeader.call(this, name, policy[name.toLowerCase()] ?? value);
            };
            for (const [key, value] of Object.entries(policy)) res.setHeader(key, value);
            if (path === "/legacy-test") {
              res.setHeader("Content-Type", "text/html");
              res.end("<!doctype html><title>Legacy test tab</title>");
              return;
            }
            if (req.url === "/sw.js?legacy") {
              res.setHeader("Content-Type", "application/javascript");
              res.end(
                legacyWorker
                  ? "self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));"
                  : readFileSync(resolve(outDir, "sw.js"), "utf8"),
              );
              return;
            }
            // "Deploy" build B: same files, a new worker version.
            if (path === "/sw.js" && swVariant) {
              res.setHeader("Content-Type", "application/javascript");
              res.end(
                readFileSync(resolve(outDir, "sw.js"), "utf8").replace(
                  /const VERSION = "[^"]+"/,
                  `const VERSION = "${swVariant}"`,
                ),
              );
              return;
            }
            if (path === "/welcome") {
              res.setHeader("Content-Type", "text/html");
              res.end(readFileSync(resolve(outDir, "welcome.html"), "utf8"));
              return;
            }
            if (!matches(spa.source, path) && !existsSync(resolve(outDir, `.${path}`))) {
              res.statusCode = 404;
              res.end("Not found");
              return;
            }
            next();
          });
        },
      },
    ],
  });
  cacheName = `shop-pro-v2-${/const VERSION = "([^"]+)"/.exec(readFileSync(resolve(outDir, "sw.js"), "utf8"))![1]}`;
  const address = server.httpServer.address();
  if (!address || typeof address === "string") throw new Error("Preview did not start");
  origin = `http://127.0.0.1:${address.port}`;
  browser = await chromium.launch({ headless: true });
});
test.afterAll(async () => {
  await browser?.close();
  await server?.close();
});

test("matches SPA paths while excluding assets and file extensions, with exact response policies", () => {
  const rule = spa;
  expect(config.rewrites[0]).toEqual({ source: "/welcome", destination: "/welcome.html" });
  for (const path of ["/", "/sign-in", "/reset", "/verify", "/ledger/nested"])
    expect(matches(rule.source, path)).toBe(true);
  for (const path of [
    "/assets",
    "/assets/main.js",
    "/assets/missing",
    "/index.html",
    "/sw.js",
    "/theme.js",
    "/welcome.html",
    "/welcome.js",
    "/favicon.ico",
    "/missing.json",
  ])
    expect(matches(rule.source, path)).toBe(false);
  for (const path of ["/", "/index.html", "/sw.js", "/reset", "/assets/app.js"]) {
    expect(headers(path)).toMatchObject({
      "strict-transport-security": "max-age=63072000; includeSubDomains",
      "x-content-type-options": "nosniff",
      "referrer-policy": "strict-origin-when-cross-origin",
      "x-frame-options": "DENY",
      "permissions-policy": "camera=(), microphone=(), geolocation=()",
      "content-security-policy":
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' https://iqbkrcgntlaphsjxwtnn.supabase.co wss://iqbkrcgntlaphsjxwtnn.supabase.co; worker-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
    });
    expect(headers(path)["cache-control"]).toBe(
      path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache",
    );
  }
  const daily = readFileSync("../.github/workflows/daily-backup.yml", "utf8");
  expect(daily).toContain("SHOP_PRO_AUDIT_SQL: v2/scripts/audit_v2_readonly.sql");
  const health = readFileSync("../.github/workflows/operations-health.yml", "utf8");
  expect(health).toContain("workflow_dispatch:");
  expect(health).not.toMatch(/^\s+(schedule|cron):/m);
});

test("opens the production app and saved theme under the exact CSP, with no violations", async () => {
  const context = await browser.newContext();
  const page = await context.newPage(),
    errors: string[] = [],
    external: string[] = [];
  // Never send a test request to the production project.
  await context.route("**/*", route =>
    new URL(route.request().url()).origin === origin
      ? route.continue()
      : (external.push(route.request().url()), route.abort()),
  );
  page.on("console", message => {
    if (/content.security.policy|violat|refused to/i.test(message.text())) errors.push(message.text());
  });
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem("shop-pro-theme", "dark");
    (window as unknown as { cspErrors: string[] }).cspErrors = [];
    document.addEventListener("securitypolicyviolation", event =>
      (window as unknown as { cspErrors: string[] }).cspErrors.push(
        `${event.violatedDirective}: ${event.blockedURI} at ${event.sourceFile}:${event.lineNumber}`,
      ),
    );
  });
  try {
    const response = await page.goto(`${origin}/sign-in`);
    await page.getByRole("heading", { name: "Sign in", exact: true }).waitFor();
    expect(await page.locator("html").getAttribute("data-theme")).toBe("dark");
    expect(response!.headers()["content-security-policy"]).toBe(headers("/")["content-security-policy"]);
    expect(await page.locator("script:not([src])").count()).toBe(0);
    expect(
      await page.evaluate(() => (window as unknown as { cspErrors: string[] }).cspErrors),
      errors.join("\n"),
    ).toEqual([]);
    expect(errors).toEqual([]);
    expect(external).toEqual([]);
    const asset = await page.locator('script[type="module"]').getAttribute("src");
    for (const path of ["/index.html", "/sw.js", asset!, "/assets/missing.js", "/missing.json"]) {
      const result = await context.request.get(`${origin}${path}`);
      expect(result.headers()["cache-control"]).toBe(headers(path)["cache-control"]);
      expect(result.headers()["x-frame-options"]).toBe("DENY");
      expect(result.status()).toBe(path.includes("missing") ? 404 : 200);
    }
  } finally {
    await context.close();
  }
});

test("signed-out visitors at the root see the landing page under the same CSP; signed-in visitors go to their books", async () => {
  const context = await browser.newContext();
  const page = await context.newPage(),
    errors: string[] = [],
    external: string[] = [];
  await context.route("**/*", route =>
    new URL(route.request().url()).origin === origin
      ? route.continue()
      : (external.push(route.request().url()), route.abort()),
  );
  page.on("console", message => {
    if (/content.security.policy|violat|refused to/i.test(message.text())) errors.push(message.text());
  });
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(() => {
    (window as unknown as { cspErrors: string[] }).cspErrors = [];
    document.addEventListener("securitypolicyviolation", event =>
      (window as unknown as { cspErrors: string[] }).cspErrors.push(
        `${event.violatedDirective}: ${event.blockedURI}`,
      ),
    );
  });
  try {
    // A leftover v1 sign-in (another Supabase project, same address) must not hide the landing page.
    await page.goto(`${origin}/welcome.html?home`);
    await page.evaluate(() =>
      localStorage.setItem(
        "sb-xarbzazjzcaezcpstiga-auth-token",
        JSON.stringify({
          refresh_token: "old",
          access_token: "old",
          user: { id: "00000000-0000-4000-8000-0000000000aa" },
        }),
      ),
    );
    await page.goto(`${origin}/`);
    await page.waitForURL(/\/welcome(\.html)?$/);
    await page.getByRole("heading", { level: 1 }).waitFor();
    expect(await page.locator("script:not([src])").count()).toBe(0);
    await page.getByRole("link", { name: "Create free account" }).first().waitFor();
    expect(await page.getByRole("link", { name: "Create free account" }).first().getAttribute("href")).toBe(
      "/sign-up",
    );
    // The hero shows the real product: its screenshot loads from this origin under the same CSP.
    await expect
      .poll(() => page.locator(".frame img").evaluate(img => (img as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
    expect(await page.evaluate(() => (window as unknown as { cspErrors: string[] }).cspErrors)).toEqual([]);
    expect(errors).toEqual([]);
    expect(external).toEqual([]);
    await page.evaluate(() =>
      localStorage.setItem(
        "sb-iqbkrcgntlaphsjxwtnn-auth-token",
        JSON.stringify({
          refresh_token: "r",
          access_token: "a",
          expires_at: 1,
          user: { id: "00000000-0000-4000-8000-000000000001" },
        }),
      ),
    );
    await page.goto(`${origin}/welcome.html`);
    await page.waitForURL(/\/overview$/);
    await page.goto(`${origin}/welcome.html?home`);
    await page.getByRole("heading", { level: 1 }).waitFor();
  } finally {
    await context.close();
  }
});

async function legacyPage() {
  legacyWorker = true;
  const context = await browser.newContext(),
    page = await context.newPage();
  await page.goto(`${origin}/legacy-test`);
  await page.evaluate(async () => {
    await navigator.serviceWorker.register("/sw.js?legacy");
    await navigator.serviceWorker.ready;
    const cache = await caches.open("v1-shell");
    await cache.put("/old-shell", new Response("v1"));
    localStorage.setItem("device-book-marker", "keep");
  });
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  return { context, page };
}
test("production startup replaces a fake v1 worker, keeps only the v2 cache and the device books", async () => {
  const { context, page } = await legacyPage();
  let loads = 0;
  page.on("load", () => loads++);
  // The worker reloads this v1-controlled tab once while we watch, so reads retry across that navigation.
  const read = <T>(fn: () => Promise<T> | T) => page.evaluate(fn).catch(() => null);
  try {
    await page.goto(`${origin}/sign-in`);
    await expect.poll(() => loads, { timeout: 15000 }).toBe(2);
    await page.getByRole("heading", { name: "Sign in", exact: true }).waitFor();
    await expect
      .poll(
        () =>
          read(async () =>
            (await navigator.serviceWorker.getRegistrations()).map(
              r =>
                new URL(r.active?.scriptURL ?? "", location.href).pathname +
                new URL(r.active?.scriptURL ?? "", location.href).search,
            ),
          ),
        { timeout: 15000 },
      )
      .toEqual(["/sw.js"]);
    await expect.poll(() => read(() => caches.keys()), { timeout: 15000 }).toEqual([cacheName]);
    expect(await page.evaluate(() => localStorage.getItem("device-book-marker"))).toBe("keep");
    await page.waitForTimeout(1000);
    expect(loads).toBe(2);
  } finally {
    await context.close();
  }
});
test("the v2 worker replaces a fake v1 worker in place, clears v1 caches and reloads two open tabs once", async () => {
  const { context, page } = await legacyPage();
  const second = await context.newPage();
  await second.goto(`${origin}/legacy-test`);
  let firstLoads = 0,
    secondLoads = 0;
  page.on("load", () => firstLoads++);
  second.on("load", () => secondLoads++);
  try {
    legacyWorker = false;
    await page.evaluate(async () => {
      await (await navigator.serviceWorker.getRegistration())!.update();
    });
    await expect.poll(() => firstLoads, { timeout: 15000 }).toBe(1);
    await expect.poll(() => secondLoads).toBe(1);
    expect(await page.evaluate(() => caches.keys())).toEqual([cacheName]);
    // A later navigation does not reload again.
    await page.reload();
    await second.reload();
    expect(firstLoads).toBe(2);
    expect(secondLoads).toBe(2);
    expect(await page.evaluate(() => localStorage.getItem("device-book-marker"))).toBe("keep");
  } finally {
    await context.close();
  }
});

async function controlledPage() {
  const context = await browser.newContext(),
    page = await context.newPage();
  await context.route("**/*", route =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
  );
  await page.goto(`${origin}/sign-in`);
  await page.getByRole("heading", { name: "Sign in", exact: true }).waitFor();
  await expect
    .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), { timeout: 15000 })
    .toBe(true);
  return { context, page };
}
test("reloading offline opens the app and the landing page from the device, never a blank page", async () => {
  const { context, page } = await controlledPage();
  try {
    await context.setOffline(true);
    await page.reload();
    await page.getByRole("heading", { name: "Sign in", exact: true }).waitFor();
    await page.goto(`${origin}/overview`);
    await expect(page.locator("#root")).not.toBeEmpty();
    await page.goto(`${origin}/welcome`);
    await page.getByRole("heading", { level: 1 }).waitFor();
    expect(await page.locator("img").count()).toBeGreaterThan(0);
    expect(
      await page.evaluate(() => [...document.images].every(img => img.complete && img.naturalWidth > 0)),
    ).toBe(true);
    // A signed-out visitor at / still goes to the landing page while offline.
    await page.goto(`${origin}/`);
    await page.waitForURL(/\/welcome(\.html)?$/);
    await page.getByRole("heading", { level: 1 }).waitFor();
  } finally {
    await context.close();
  }
});
test("a signed-in shop reloads offline into its books, with the last data from the device", async () => {
  const { context, page } = await controlledPage();
  try {
    // The device already holds this business (as after a first sync). Nothing below reaches Supabase.
    await page.evaluate(
      async ({ userId, organization, accounts }) => {
        const payload = btoa(JSON.stringify({ aal: "aal1", sub: userId, exp: 4102444800 }));
        localStorage.setItem(
          "sb-iqbkrcgntlaphsjxwtnn-auth-token",
          JSON.stringify({
            access_token: `h.${payload}.s`,
            refresh_token: "r",
            token_type: "bearer",
            expires_in: 3600,
            expires_at: 4102444800,
            user: {
              id: userId,
              email: "ali@example.test",
              user_metadata: { name: "Ali Raza" },
              app_metadata: {},
              aud: "authenticated",
              created_at: "2020-01-01T00:00:00Z",
              factors: [],
            },
          }),
        );
        localStorage.setItem(`v2-business:${userId}`, organization.id);
        await new Promise<void>((done, fail) => {
          const open = indexedDB.open(`shop-pro-v2:${userId}:${organization.id}`, 1);
          open.onupgradeneeded = () => {
            open.result.createObjectStore("meta");
            for (const t of ["organizations", "accounts", "people", "items", "entries", "outbox"])
              open.result.createObjectStore(t, { keyPath: t === "outbox" ? "op_id" : "id" });
          };
          open.onerror = () => fail(open.error);
          open.onsuccess = () => {
            const tx = open.result.transaction(["meta", "organizations", "accounts"], "readwrite");
            tx.objectStore("meta").put(
              {
                userId,
                orgId: organization.id,
                deviceId: crypto.randomUUID(),
                cursor: 1,
                revision: 0,
                acknowledgements: {},
                synced_at: "2026-12-20T00:00:00Z",
              },
              "state",
            );
            tx.objectStore("organizations").put(organization);
            for (const a of accounts) tx.objectStore("accounts").put(a);
            tx.oncomplete = () => {
              open.result.close();
              done();
            };
            tx.onerror = () => fail(tx.error);
          };
        });
      },
      { userId: fixture.userId, organization: fixture.organization, accounts: fixture.accounts },
    );
    await context.setOffline(true);
    await page.goto(`${origin}/overview`);
    await page.locator("#page-title").filter({ hasText: "Overview" }).waitFor();
    await expect(page.getByText(fixture.organization.name).first()).toBeVisible();
    await expect(page.getByText("Cash in hand").first()).toBeVisible();
    await page.reload();
    await expect(page.getByText(fixture.organization.name).first()).toBeVisible();
  } finally {
    await context.close();
  }
});
test("caches only this build's own files: no API, cross-origin or non-200 responses", async () => {
  const { context, page } = await controlledPage();
  try {
    expect(await page.evaluate(async () => (await fetch("/missing.json")).status)).toBe(404);
    await page.goto(`${origin}/sign-up`);
    await page.getByRole("heading", { name: "Create account" }).waitFor();
    const list: string[] = JSON.parse(
      /const PRECACHE = (\[.*?\]);/.exec(readFileSync(resolve(outDir, "sw.js"), "utf8"))![1]!,
    );
    const cached = await page.evaluate(async () =>
      Promise.all(
        (await caches.keys()).map(
          async name => [name, (await (await caches.open(name)).keys()).map(r => r.url)] as const,
        ),
      ),
    );
    expect(cached.map(([name]) => name)).toEqual([cacheName]);
    for (const url of cached[0]![1]) {
      const u = new URL(url);
      expect(u.origin).toBe(origin);
      expect(list.includes(u.pathname) || u.pathname.startsWith("/assets/")).toBe(true);
    }
    expect(cached[0]![1].some(url => url.includes("supabase") || url.includes("missing"))).toBe(false);
  } finally {
    await context.close();
  }
});
test("a new build offers a Reload toast, switches only when asked, and never reloads by itself", async () => {
  const { context, page } = await controlledPage();
  let loads = 0;
  page.on("load", () => loads++);
  try {
    await page.getByLabel("Email").fill("typing@example.test");
    swVariant = "build-b-test";
    await page.evaluate(async () => {
      await (await navigator.serviceWorker.getRegistration())!.update();
    });
    const toast = page.getByRole("status").filter({ hasText: "A new version of Shop Pro is ready" });
    await toast.waitFor({ timeout: 15000 });
    await page.waitForTimeout(6000); // longer than an ordinary toast; this one stays
    await expect(toast).toBeVisible();
    expect(loads).toBe(0);
    expect(await page.getByLabel("Email").inputValue()).toBe("typing@example.test");
    await toast.getByRole("button", { name: "Reload" }).click();
    await expect.poll(() => loads, { timeout: 15000 }).toBe(1);
    await page.getByRole("heading", { name: "Sign in", exact: true }).waitFor();
    await expect.poll(() => page.evaluate(() => caches.keys())).toEqual(["shop-pro-v2-build-b-test"]);
    await page.waitForTimeout(1000);
    expect(loads).toBe(1);
  } finally {
    swVariant = "";
    await context.close();
  }
});

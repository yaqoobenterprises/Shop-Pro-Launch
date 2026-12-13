import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  testMatch: "accounting.spec.ts",
  outputDir: "./backups/playwright",
  use: {
    baseURL: "http://127.0.0.1:3281",
    channel: process.env.SHOP_PRO_BROWSER_CHANNEL,
    reducedMotion: "reduce",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "npm run dev -- --port 3281 --host 127.0.0.1 --strictPort",
    url: "http://127.0.0.1:3281",
    env: {
      VITE_SUPABASE_URL: "",
      VITE_SUPABASE_PUBLISHABLE_KEY: "",
      VITE_SUPABASE_ANON_KEY: "",
      VITE_ENABLE_INVENTORY: "true",
    },
  },
});

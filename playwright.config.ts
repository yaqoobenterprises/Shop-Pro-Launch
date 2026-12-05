import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './e2e', testMatch: '*.e2e.ts', workers: 1, retries: 0, timeout: 120000,
  expect: { timeout: 15000 }, reporter: 'line', outputDir: 'backups/browser-results',
  use: { baseURL: 'http://127.0.0.1:3101', actionTimeout: 15000, ignoreHTTPSErrors: true, browserName: 'chromium', viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce', trace: 'off', screenshot: 'off', video: 'off' },
  webServer: { command: 'node scripts/serve_isolated_ui.mjs', url: 'http://127.0.0.1:3101', reuseExistingServer: false, timeout: 30000 },
});

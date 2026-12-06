import { defineConfig } from '@playwright/test';
import { resolve } from 'node:path';
const remote=process.env.SHOP_PRO_PREVIEW_URL;
export default defineConfig({
  testDir:'.',testMatch:'preview.e2e.ts',workers:1,retries:0,timeout:120000,expect:{timeout:30000},reporter:'line',outputDir:'../backups/preview-browser-results',
  use:{baseURL:remote||'http://127.0.0.1:3102',browserName:'chromium',channel:process.env.PREVIEW_USE_CHROME==='1'?'chrome':undefined,viewport:{width:1280,height:900},trace:'off',video:'off',screenshot:'off'},
  webServer:remote?undefined:{command:'node scripts/serve_preview.mjs',cwd:resolve(import.meta.dirname,'..'),url:'http://127.0.0.1:3102',reuseExistingServer:false},
});

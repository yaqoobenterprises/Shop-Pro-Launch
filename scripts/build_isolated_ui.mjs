import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
assert.equal(process.env.SHOP_PRO_ISOLATED_TESTS, '1');
const status = JSON.parse(await readFile(process.env.SHOP_PRO_BROWSER_STATUS_FILE, 'utf8'));
const url = status.API_URL || status.api_url;
assert(['localhost','127.0.0.1'].includes(new URL(url).hostname), 'Browser verification must use the isolated local API.');
const child = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--mode', 'isolated'], {
  env: { ...process.env, VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: status.ANON_KEY || status.anon_key, VITE_SUPABASE_ANON_KEY: '' }, stdio: 'inherit', windowsHide: true,
});
child.on('error', () => { process.exitCode = 1; });
child.on('exit', code => { process.exitCode = code || 0; });

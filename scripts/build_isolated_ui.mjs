import assert from 'node:assert/strict';
import { readFile, chmod } from 'node:fs/promises';
import { spawn, spawnSync } from 'node:child_process';
import { join } from 'node:path';
assert.equal(process.env.SHOP_PRO_ISOLATED_TESTS, '1');
const status = JSON.parse(await readFile(process.env.SHOP_PRO_BROWSER_STATUS_FILE, 'utf8'));
const url = status.API_URL || status.api_url;
assert(['localhost','127.0.0.1'].includes(new URL(url).hostname), 'Browser verification must use the isolated local API.');
assert(process.env.RUNNER_TEMP, 'Use the isolated CI runner for its temporary TLS identity.');
const key = join(process.env.RUNNER_TEMP, 'shop-pro-ui-test.key'), cert = join(process.env.RUNNER_TEMP, 'shop-pro-ui-test.crt');
const tls = spawnSync('openssl', ['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,'-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1,DNS:localhost'], { stdio: 'ignore', windowsHide: true });
assert.equal(tls.status, 0, 'Could not create the isolated HTTPS test identity.'); await chmod(key, 0o600);
const child = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--mode', 'isolated'], {
  env: { ...process.env, VITE_SUPABASE_URL: 'https://127.0.0.1:54329', VITE_SUPABASE_PUBLISHABLE_KEY: status.ANON_KEY || status.anon_key, VITE_SUPABASE_ANON_KEY: '' }, stdio: 'inherit', windowsHide: true,
});
child.on('error', () => { process.exitCode = 1; });
child.on('exit', code => { process.exitCode = code || 0; });

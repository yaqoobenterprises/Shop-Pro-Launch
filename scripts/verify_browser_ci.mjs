import { spawn } from 'node:child_process';
import { setTimeout } from 'node:timers/promises';
import assert from 'node:assert/strict';

const preview = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4173', '--strictPort'], { windowsHide: true, stdio: 'ignore' });
let failed = false;
preview.on('error', () => { failed = true; });
try {
  let ready = false;
  for (let attempt = 0; attempt < 40; attempt++) {
    assert.equal(failed, false, 'Isolated preview failed to start.');
    try { ready = (await fetch('http://127.0.0.1:4173', { signal: AbortSignal.timeout(1000) })).ok; } catch { /* Wait for the owned preview only. */ }
    if (ready) break;
    await setTimeout(250);
  }
  assert.ok(ready, 'Isolated preview was not ready.');
  for (const script of ['scripts/verify_release_browser.mjs','scripts/verify_quick_entry_browser.mjs']) {
    const child = spawn(process.execPath, [script], { windowsHide: true, stdio: 'inherit' });
    const result = await new Promise((resolve, reject) => { child.on('error', reject); child.on('exit', resolve); });
    assert.equal(result, 0, `Isolated browser acceptance failed: ${script}`);
  }
} finally { preview.kill(); }

// Isolated local Chromium smoke (also run in CI). Install locked dependencies, then run
// SHOP_PRO_BROWSER_URL=http://127.0.0.1:4173 node scripts/verify_release_browser.mjs
// SHOP_PRO_PLAYWRIGHT_MODULE may point to an existing Playwright index.mjs file URL.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';

const base = new URL(process.env.SHOP_PRO_BROWSER_URL || 'http://127.0.0.1:4173');
assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname), 'Use an isolated local build only.');
const { chromium } = await import(process.env.SHOP_PRO_PLAYWRIGHT_MODULE || 'playwright');
const axePath = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
const output = resolve('backups/release-audit-browser');
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.SHOP_PRO_CHROMIUM_EXECUTABLE || undefined });
const results = [], errors = [], external = [], expectedOfflineErrors = [], accessibilityFailures = [];
let lastPage;

async function visibleButton(page, name) {
  for (const button of await page.getByRole('button', { name, exact: true }).all()) {
    if (await button.isVisible()) return button;
  }
  return null;
}
async function navigate(page, name) {
  await page.waitForFunction(label => [...document.querySelectorAll('button')].some(button => {
    const text = button.getAttribute('aria-label') || button.textContent.trim();
    return [label, 'More navigation options'].includes(text) && button.checkVisibility();
  }), name);
  let button = await visibleButton(page, name);
  if (!button) {
    await page.getByRole('button', { name: 'More navigation options' }).click();
    button = await visibleButton(page, name);
  }
  assert.ok(button, `Missing navigation: ${name}`);
  await button.click();
  await page.getByRole('heading', { name, exact: true }).first().waitFor();
  await page.locator('.sp-workspace-page:not([aria-busy="true"])').first().waitFor();
  if (name === 'Reports') await page.waitForFunction(() => {
    const summary = document.querySelector('.sp-financial-summary');
    return summary && summary.getAttribute('aria-busy') === 'false';
  });
  await page.waitForFunction(() => !document.querySelector('.sp-workspace-page [aria-busy="true"]'));
}
async function checkLayout(page, name, width, theme) {
  if (name === 'Transactions') {
    const count = await page.locator('.transaction-register-head').boundingBox();
    const filter = await page.locator('.transactions-filter-toggle').boundingBox();
    assert.ok(count && filter);
    const overlaps = Math.min(count.x + count.width, filter.x + filter.width) - Math.max(count.x, filter.x) > 1 &&
      Math.min(count.y + count.height, filter.y + filter.height) - Math.max(count.y, filter.y) > 1;
    assert.equal(overlaps, false, `Count overlaps Filters at ${width}px ${theme}`);
  }
  const dimensions = await page.evaluate(() => ({ width: innerWidth, content: document.documentElement.scrollWidth }));
  assert.ok(dimensions.content <= dimensions.width + 1, `${name} overflows at ${width}/${theme}: ${JSON.stringify(dimensions)}`);
  if (!(await page.evaluate(() => Boolean(window.axe)))) await page.addScriptTag({ path: axePath });
  const accessibility = await page.evaluate(async () => {
    const { violations } = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] } });
    return violations.map(item => ({ id: item.id, impact: item.impact, nodes: item.nodes.map(node => node.target) }));
  });
  if (accessibility.length) accessibilityFailures.push({ name, width, theme, violations: accessibility });
  results.push({ name, width, theme, overflow: false });
  console.log(`Checked ${name} at ${width}px ${theme}`);
  if ((width === 390 && theme === 'light') || (width === 1440 && theme === 'light') || (width === 320 && theme === 'dark')) {
    if (['Overview', 'Cash Book', 'Transactions', 'Reports', 'Customer Credit'].includes(name)) {
      await page.screenshot({ path: resolve(output, `${name.toLowerCase().replaceAll(' ', '-')}-${width}-${theme}.png`), fullPage: true });
    }
  }
}

try {
  for (const width of [320, 390, 1440]) for (const theme of ['light', 'dark']) {
    const context = await browser.newContext({ viewport: { width, height: width > 1000 ? 1000 : 844 }, colorScheme: theme, reducedMotion: 'reduce', acceptDownloads: true });
    await context.addInitScript(value => localStorage.setItem('yaqoob-theme', value), theme);
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== base.origin && !['data:', 'blob:'].includes(url.protocol)) {
        external.push(url.origin);
        return route.abort();
      }
      return route.continue();
    });
    const page = await context.newPage();
    let offline = false;
    lastPage = page;
    page.setDefaultTimeout(20_000);
    page.setDefaultNavigationTimeout(20_000);
    if (width === 390 && theme === 'light') {
      const cdp = await context.newCDPSession(page);
      await cdp.send('Network.enable');
      await cdp.send('Network.emulateNetworkConditions', { offline:false,latency:400,downloadThroughput:160000,uploadThroughput:64000,connectionType:'cellular3g' });
      page.setDefaultTimeout(60_000); page.setDefaultNavigationTimeout(60_000);
      results.push({ name:'slow mobile network (400ms, 160KB/s)',width,theme,passed:true });
    }
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
      if (message.type() !== 'error') return;
      if (offline && message.text() === 'Failed to load resource: net::ERR_INTERNET_DISCONNECTED') {
        expectedOfflineErrors.push({ width, theme, url: message.location().url });
      } else errors.push(message.text());
    });
    await page.goto(base.href);
    // A newly installed worker deliberately does not claim an existing tab.
    // Reopen online once so offline reload exercises the installed shell.
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await page.reload();
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    console.log(`Opening ${width}px ${theme} demo`);
    await page.getByRole('button', { name: 'Try demo', exact: true }).click();
    await navigate(page, 'Overview');
    await checkLayout(page, 'Overview', width, theme);
    await navigate(page, 'Cash Book');
    if (width === 1440 && theme === 'light') {
      await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
      await checkLayout(page, 'Cash Book at 200% text size', width, theme);
      await page.keyboard.press('Tab');
      assert.ok(await page.evaluate(() => document.activeElement?.matches(':focus-visible')), 'Keyboard focus must be visible.');
      await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
      results.push({ name: '200% text reflow and keyboard focus', width, theme, passed: true });
    }
    const form = page.getByRole('form', { name: 'New Cash Book entry' });
    await form.getByLabel('Amount', { exact: true }).fill('1.005');
    await form.getByRole('button', { name: 'Post entry', exact: true }).click();
    await form.getByRole('alert').filter({ hasText: 'Enter a valid amount' }).waitFor();
    const description = `Synthetic release ${width} ${theme}`;
    await form.getByLabel('Amount', { exact: true }).fill('12.34');
    await form.getByRole('button', { name: 'Add a note', exact: true }).click();
    await form.getByLabel('Description', { exact: true }).fill(description);
    await form.getByRole('button', { name: 'Post entry', exact: true }).click();
    await form.getByRole('status').filter({ hasText: 'Entry posted.' }).waitFor();
    await checkLayout(page, 'Cash Book', width, theme);
    for (const name of ['Transactions', 'Accounts', 'Reports', 'LedgerMate', 'Customer Credit']) {
      await navigate(page, name);
      if (name === 'Transactions') await page.getByText(description, { exact: true }).first().waitFor();
      if (name === 'LedgerMate') await page.getByText(/Answers use local transactions; conversational AI requires sign-in/).waitFor();
      if (name === 'Customer Credit') await page.getByRole('heading', { name: 'Customer credit is available when you sign in' }).waitFor();
      await checkLayout(page, name, width, theme);
      if (name === 'Accounts') {
        await page.getByRole('button', { name: 'Move money', exact: true }).click();
        await page.locator('#aq-account-transfer').getByLabel('Amount', { exact: true }).fill('1.23');
        await page.getByRole('button', { name: 'Post transfer', exact: true }).click();
        await page.getByText('Transfer pending on this device. It will sync when connected.', { exact: true }).waitFor();
        results.push({ name: 'local transfer acknowledgement', width, theme, passed: true });
      }
      if (name === 'Reports') {
        const trigger = page.getByRole('button', { name: 'Export', exact: true });
        await trigger.click();
        const dialog = page.getByRole('dialog', { name: 'Export report' });
        const downloaded = page.waitForEvent('download');
        await dialog.getByRole('button', { name: 'Download', exact: true }).click();
        const file = await downloaded;
        assert.ok(file.suggestedFilename().endsWith('.xlsx'));
        await file.saveAs(resolve(output, `synthetic-report-${width}-${theme}.xlsx`));
        assert.equal(await file.failure(), null);
        await dialog.waitFor({ state: 'hidden' });
        assert.equal(await trigger.evaluate(element => element === document.activeElement), true);
        results.push({ name: 'workbook download and returned focus', width, theme, passed: true });
      }
    }
    await navigate(page, 'Cash Book');
    offline = true;
    await context.setOffline(true);
    await page.reload();
    await navigate(page, 'Cash Book');
    await navigate(page, 'Transactions');
    await page.getByText(description, { exact: true }).first().waitFor();
    results.push({ name: 'offline retained entry', width, theme, passed: true });
    await context.close();
  }
  assert.deepEqual(external, [], 'The isolated demo attempted an external request.');
  assert.deepEqual(errors, [], 'Browser errors occurred.');
  assert.deepEqual(expectedOfflineErrors, [], 'Packaged offline assets failed to load.');
  await writeFile(resolve(output, 'results.json'), JSON.stringify({ results, errors, external, expectedOfflineErrors, accessibilityFailures }, null, 2));
  assert.deepEqual(accessibilityFailures, [], `Accessibility violations: ${JSON.stringify(accessibilityFailures)}`);
  console.log(`Passed ${results.length} local Chromium checks; evidence: ${output}`);
} catch (error) {
  if (lastPage && !lastPage.isClosed()) {
    console.error((await lastPage.locator('body').innerText()).slice(0, 5000));
    await lastPage.screenshot({ path: resolve(output, 'failure.png'), fullPage: true });
  }
  throw error;
} finally {
  await browser.close();
}

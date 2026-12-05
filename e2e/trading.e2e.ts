import { test, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
import { createHmac } from 'node:crypto';

test.afterEach(async ({ page }, info) => {
  if (info.status !== info.expectedStatus) {
    await mkdir('backups/browser-evidence', { recursive: true });
    await page.screenshot({ path: 'backups/browser-evidence/failure.png', fullPage: true, mask: [page.locator('input[type="password"]'), page.locator('#aq-mfa-code')] });
  }
});

test('invited owner signs in with MFA, posts one sale, prints a receipt and edits a mobile draft', async ({ page }) => {
  assert.equal(process.env.SHOP_PRO_ISOLATED_TESTS, '1');
  const fixture = JSON.parse(await readFile(process.env.SHOP_PRO_RESTORE_FIXTURE_FILE!, 'utf8'));
  const status = JSON.parse(await readFile(process.env.SHOP_PRO_BROWSER_STATUS_FILE!, 'utf8'));
  assert(['localhost','127.0.0.1'].includes(new URL(status.API_URL || status.api_url).hostname));
  const api = new URL('https://127.0.0.1:54329');
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return [api.origin,'http://127.0.0.1:3101'].includes(url.origin) ? route.continue() : route.abort();
  });
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/?view=books&tab=sale');
  await page.getByRole('banner').getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByLabel('Email address', { exact: true }).fill(fixture.email);
  await page.getByLabel('Password', { exact: true }).fill(fixture.password);
  await page.locator('form').getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByLabel('6-digit authenticator code')).toBeVisible();
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = '';
  for (const character of fixture.secret.replaceAll('=', '').toUpperCase()) bits += alphabet.indexOf(character).toString(2).padStart(5, '0');
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const hash = createHmac('sha1', Buffer.from((bits.match(/.{8}/g) || []).map(byte => parseInt(byte, 2)))).update(counter).digest(), offset = hash.at(-1)! & 15;
  const code = ((hash.readUInt32BE(offset) & 0x7fffffff) % 1000000).toString().padStart(6, '0');
  await page.getByLabel('6-digit authenticator code').fill(code);
  await page.getByRole('button', { name: 'Verify and continue' }).click();
  await expect(page.getByRole('heading', { name: 'Business books', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Synthetic copy service', exact: true }).click();
  const response = page.waitForResponse(result => result.url().endsWith('/rpc/finance_post_trade') && result.request().method() === 'POST');
  await page.getByRole('button', { name: 'Post sale', exact: true }).click();
  const postedResponse = await response; expect(postedResponse.ok()).toBe(true);
  const receipt = await postedResponse.json();
  expect(receipt.organizationId).toBe(fixture.shop); expect(receipt.totalMinor).toBe('1000');
  await expect(page.getByRole('heading', { name: `${receipt.number} posted`, exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Post sale', exact: true })).toHaveCount(0);
  const authorization = await postedResponse.request().headerValue('authorization'); assert(authorization);
  const stored = await page.request.post(`${api.origin}/rest/v1/rpc/finance_workspace`, { headers: { apikey: status.ANON_KEY || status.anon_key, authorization }, data: { p_org: fixture.shop, p_section: 'DOCUMENT', p_query: { id: receipt.id } } });
  expect(stored.ok()).toBe(true); const document = await stored.json();
  expect(document.document.totalMinor).toBe('1000'); expect(document.outstandingMinor).toBe('0'); expect(document.payments[0].amountMinor).toBe('1000');
  const nav = page.getByRole('navigation', { name: 'Business books sections' });
  await nav.getByRole('button', { name: 'Documents', exact: true }).click();
  await page.getByRole('button', { name: new RegExp(receipt.number) }).click();
  await expect(page.getByRole('button', { name: 'Print / save PDF', exact: true })).toBeEnabled();
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('[data-finance-print-root]')).toBeVisible();
  await mkdir('backups/browser-evidence', { recursive: true });
  await page.screenshot({ path: 'backups/browser-evidence/receipt.png', fullPage: true });
  await page.pdf({ path: 'backups/browser-evidence/receipt.pdf', format: 'A4', printBackground: true });
  await page.emulateMedia({ media: 'screen' });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByLabel('Business section', { exact: true }).selectOption('sale');
  const item = page.getByRole('button', { name: 'Synthetic copy service', exact: true });
  await item.focus(); await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Save draft on this device', exact: true }).click();
  await expect(page.getByText('Saved on this device. Review and post when ready.', { exact: true })).toBeVisible();
  await page.getByLabel('Business section', { exact: true }).selectOption('drafts');
  await page.getByRole('button', { name: 'Edit saved entry', exact: true }).click();
  await page.getByLabel('Quantity', { exact: true }).fill('2');
  await page.getByRole('button', { name: 'Save changes to draft', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Edit saved entry', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('heading', { name: 'Drafts on this device', exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'backups/browser-evidence/mobile-drafts.png', fullPage: true });
  expect(errors).toEqual([]);
});

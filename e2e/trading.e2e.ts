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

test('invited owner uses inventory inside the original desktop and phone workspace', async ({ page }) => {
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
  await page.goto('/');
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
  await expect(page.getByRole('heading',{name:'Overview',exact:true,level:1})).toBeVisible();
  const sidebar=page.getByRole('complementary',{name:'Workspace sidebar'});await sidebar.getByRole('button',{name:'Inventory',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Inventory',exact:true,level:1})).toBeVisible();
  await page.getByRole('button',{name:'Add item',exact:true}).click();await page.getByLabel('Item name',{exact:true}).fill('Synthetic inventory item');await page.getByLabel('Opening stock',{exact:true}).fill('10');await page.getByLabel('Purchase rate (PKR)',{exact:true}).fill('2');await page.getByLabel('Sale rate (PKR)',{exact:true}).fill('3');
  const response=page.waitForResponse(result=>result.url().endsWith('/rpc/inventory_write')&&result.request().method()==='POST');await page.getByRole('dialog').getByRole('button',{name:'Add item',exact:true}).click();const posted=await response;expect(posted.ok()).toBe(true);const item=await posted.json();expect(item.quantity).toBe('10.000');
  const row=page.getByRole('row',{name:/Synthetic inventory item/});await expect(row).toContainText('10');await row.getByRole('button',{name:'Stock out',exact:true}).click();await page.getByLabel('Quantity (piece)',{exact:true}).fill('3');await page.getByLabel('Reason / reference',{exact:true}).fill('Sold at counter');await page.getByRole('button',{name:'Remove stock',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);await expect(row).toContainText('7');
  await mkdir('backups/browser-evidence', { recursive: true });
  await page.screenshot({ path: 'backups/browser-evidence/inventory-desktop.png', fullPage: true });
  await sidebar.getByRole('button', { name: 'New entry', exact: true }).click();
  await expect(sidebar.getByRole('button', { name: 'Cashbook', exact: true })).toHaveAttribute('aria-current', 'page');
  const postedTotals = page.getByText('Posted totals · Pending entries are included after syncing.', { exact: true });
  await expect(postedTotals).toBeVisible();
  await page.screenshot({ path: 'backups/browser-evidence/cashbook-desktop.png', fullPage: true });

  await page.setViewportSize({ width: 375, height: 812 });
  await expect(postedTotals).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'backups/browser-evidence/cashbook-mobile.png', fullPage: true });
  await page.getByRole('button', { name: 'More navigation options' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Inventory', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Inventory', exact: true, level: 1 })).toBeVisible();
  await expect(row.getByRole('cell').first()).toContainText('7 piece');
  await expect(page.getByText('Loading inventory…', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add item', exact: true })).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'backups/browser-evidence/inventory-mobile.png', fullPage: true });
  expect(errors).toEqual([]);
});

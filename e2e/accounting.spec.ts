import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
test.beforeEach(({ page }) => {
  page.on('pageerror', error => console.error('Browser error:', error.message));
  page.on('console', message => { if (message.type() === 'error') console.error('Browser console:', message.text()); });
});

async function open(page: Page) {
  await page.route('**/*', route => new URL(route.request().url()).origin === 'http://127.0.0.1:3281' ? route.continue() : route.abort());
  await page.goto('/'); await page.getByRole('button', { name: 'Open local review' }).click();
  await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible();
}
async function navigate(page: Page, name: string) {
  await expect(page.locator('.accounting-app')).toBeVisible();
  const button = page.locator('.ac-sidebar').getByRole('button', { name, exact: true, includeHidden: true });
  if (!await button.isVisible()) await page.getByRole('button', { name: 'Open navigation' }).click();
  await button.click();
}
async function cashReceipt(page: Page) {
  await page.getByRole('button', { name: 'New transaction', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Business date').fill('2026-12-01'); await dialog.getByLabel('Reference', { exact: true }).fill('RCPT-001');
  await dialog.getByLabel('Description', { exact: true }).fill('Synthetic service payment');
  await dialog.getByLabel('Deposit to').selectOption('coa-1110'); await dialog.getByLabel('Income or other account').selectOption('coa-4100');
  await dialog.getByLabel('Amount · PKR').fill('1000.01'); await dialog.getByRole('button', { name: 'Post transaction' }).click();
  await expect(dialog).toBeHidden();
}
test('exact cash posting survives reload; a used inactive account retains its ledger and reports', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await open(page); await cashReceipt(page);
  await navigate(page, 'Chart of Accounts'); await page.getByRole('button', { name: 'Cash on hand', exact: true }).click();
  await expect(page.getByRole('row', { name: /RCPT-001/ })).toContainText('1,000.01');
  await page.reload(); await page.getByRole('button', { name: 'Open local review' }).click();
  await navigate(page, 'Chart of Accounts');
  await page.getByRole('button', { name: 'Edit Service revenue', exact: true }).click();
  await page.getByRole('dialog').getByLabel('Active account', { exact: true }).uncheck();
  await page.getByRole('dialog').getByRole('button', { name: 'Save account' }).click(); await expect(page.getByRole('dialog')).toBeHidden();
  await navigate(page, 'Reports'); await expect(page.getByText('Debits and credits agree')).toBeVisible();
  await expect(page.getByRole('row', { name: /4100 Service revenue/ })).toContainText('1,000.01');
  expect(errors).toEqual([]);
});
test('customer invoice and partial receipt allocate and reverse without losing the source history', async ({ page }) => {
  await open(page); await navigate(page, 'Contacts'); await page.getByRole('button', { name: 'New contact' }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel('Contact code').fill('C001'); await dialog.getByLabel('Name', { exact: true }).fill('Acme test customer');
  await dialog.getByRole('button', { name: 'Save contact' }).click(); await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Acme test customer', exact: true }).click();
  await page.getByRole('button', { name: 'New invoice', exact: true }).click(); dialog = page.getByRole('dialog');
  await dialog.getByLabel('Business date').fill('2026-12-01'); await dialog.getByLabel('Due date').fill('2026-12-10');
  await dialog.getByLabel('Reference', { exact: true }).fill('INV-001'); await dialog.getByLabel('Description', { exact: true }).fill('Synthetic credit service');
  await dialog.getByLabel('Income account').selectOption('coa-4100'); await dialog.getByLabel('Amount · PKR').fill('500.05');
  await dialog.getByRole('button', { name: 'Post invoice' }).click(); await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Receive payment' }).click(); dialog = page.getByRole('dialog');
  await dialog.getByLabel('Business date').fill('2026-12-02'); await dialog.getByLabel('Reference', { exact: true }).fill('PAY-001');
  await dialog.getByLabel('Description', { exact: true }).fill('Synthetic partial receipt'); await dialog.getByLabel('Cash or bank account').selectOption('coa-1110');
  await dialog.getByLabel('Amount · PKR').fill('200.02'); await dialog.getByRole('button', { name: 'Post receipt' }).click(); await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Documents & settlement' }).click();
  await page.getByRole('row', { name: /INV-001/ }).getByRole('button', { name: 'Allocate', exact: true }).click(); dialog = page.getByRole('dialog');
  const paymentId = await dialog.getByLabel('Payment to allocate').locator('option').filter({ hasText: 'PAY-001' }).getAttribute('value');
  await dialog.getByLabel('Payment to allocate').selectOption(paymentId!);
  await dialog.getByLabel('Amount · PKR').fill('200.02'); await dialog.getByRole('button', { name: 'Save allocation' }).click(); await expect(dialog).toBeHidden();
  await expect(page.getByRole('row', { name: /INV-001.*invoice/i }).first()).toContainText('300.03');
  await page.getByRole('button', { name: 'Reverse allocation', exact: true }).click(); dialog = page.getByRole('dialog');
  await dialog.getByLabel('Reason').fill('Link was assigned incorrectly'); await dialog.getByRole('button', { name: 'Reverse allocation', exact: true }).click();
  await expect(dialog).toBeHidden(); await expect(page.getByRole('row', { name: /INV-001.*invoice/i }).first()).toContainText('500.05');
  await expect(page.getByText('Link was assigned incorrectly', { exact: false })).toBeVisible();
});
test('bank reconciliation protects its source and period lock rejects backdated posting', async ({ page }) => {
  await open(page); await cashReceipt(page); await navigate(page, 'Reconcile');
  await page.getByLabel('Cash or bank account').selectOption('coa-1110'); await page.getByLabel('Statement from', { exact: true }).fill('2026-12-01');
  await page.getByLabel('Statement to', { exact: true }).fill('2026-12-02');
  await page.getByLabel('Statement opening balance · PKR').fill('0'); await page.getByLabel('Statement closing balance · PKR').fill('1000.01');
  await page.getByRole('checkbox', { name: /Match RCPT-001/ }).check();
  await page.getByRole('button', { name: /Complete reconciliation/ }).click();
  await expect(page.getByText('Reconciliation saved.', { exact: false })).toBeVisible();
  await navigate(page, 'Settings'); await page.getByLabel('Lock transactions through').fill('2026-12-02');
  await page.getByRole('button', { name: 'Save period lock' }).click(); await expect(page.getByText('Period lock saved.', { exact: true })).toBeVisible();
  await navigate(page, 'Overview'); await page.getByRole('button', { name: 'New transaction', exact: true }).click();
  await page.getByRole('dialog').getByLabel('Business date').fill('2026-12-01');
  await page.getByRole('dialog').getByLabel('Reference', { exact: true }).fill('LOCKED');
  await page.getByRole('dialog').getByLabel('Description', { exact: true }).fill('Should be blocked');
  await page.getByRole('dialog').getByLabel('Income or other account').selectOption('coa-4100');
  await page.getByRole('dialog').getByLabel('Amount · PKR').fill('1'); await page.getByRole('button', { name: 'Post transaction' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('locked');
});
test('mobile navigation, account directory and journal dialog stay inside the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await open(page); await navigate(page, 'Chart of Accounts');
  await expect(page.getByRole('heading', { name: 'Chart of Accounts', exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  await page.locator('.ac-main').evaluate(element => { element.scrollTop = 1399; });
  await expect.poll(() => page.locator('.ac-main').evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  await navigate(page, 'Overview');
  await expect.poll(() => page.locator('.ac-main').evaluate(element => element.scrollTop)).toBe(0);
  await page.getByRole('button', { name: 'New transaction', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible(); await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toBeHidden();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
});
test('a downloaded backup restores into a separate empty browser book and cannot overwrite existing records', async ({ page, browser }) => {
  await open(page); await cashReceipt(page); await navigate(page, 'Settings');
  const downloaded = page.waitForEvent('download'); await page.getByRole('button', { name: 'Export full backup' }).click();
  const file = await (await downloaded).path(); expect(file).toBeTruthy();
  const backup = JSON.parse(await readFile(file!, 'utf8'));
  expect(backup.book.journals).toHaveLength(1); expect(backup.book.localAudit).toHaveLength(1);
  const context = await browser.newContext();
  try {
    const restored = await context.newPage(); await open(restored); await navigate(restored, 'Settings');
    await restored.getByLabel('Choose accounting backup').setInputFiles(file!);
    await restored.getByRole('checkbox', { name: /Restore .* into this empty book/ }).check();
    await restored.getByRole('button', { name: 'Validate & restore backup' }).click();
    await expect(restored.getByText('Backup restored.', { exact: false })).toBeVisible();
    await navigate(restored, 'Overview'); await expect(restored.getByText('1,000.01', { exact: true }).first()).toBeVisible();
    await navigate(restored, 'Settings'); await expect(restored.getByLabel('Choose accounting backup')).toHaveCount(0);
  } finally { await context.close(); }
});

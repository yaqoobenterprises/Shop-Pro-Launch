// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CASHIER, FINANCE_SHOP, financeDatabase } from './fixtures/financeDatabase';

describe('versioned master records with preserved accounting history', () => {
  let f: Awaited<ReturnType<typeof financeDatabase>>;
  beforeEach(async () => { f = await financeDatabase(); });
  afterEach(async () => { await f?.close(); });
  const update = (kind: string, row: { id: string; version: number }, data: object) => f.rpc('finance_save_record', [FINANCE_SHOP, kind, row.id, row.version, JSON.stringify(data)]);

  it('creates and renames accounts without changing money and blocks stale or non-owner edits', async () => {
    const wallet = await f.record('ACCOUNT', { name: 'Business Easypaisa', kind: 'WALLET' });
    expect(wallet.version).toBe(1);
    await update('ACCOUNT', wallet, { name: 'Shop Easypaisa', kind: 'WALLET' });
    await expect(update('ACCOUNT', wallet, { name: 'Old browser' })).rejects.toThrow(/changed/);
    const page = await f.rpc('finance_workspace', [FINANCE_SHOP, 'ACCOUNTS', '{}']);
    expect(page.rows.find((row: { id: string }) => row.id === wallet.id)).toMatchObject({ name: 'Shop Easypaisa', version: 2 });
    expect(await f.admin('SELECT count(*)::INT n FROM finance_journal_lines')).toEqual([{ n: 0 }]);
    await f.identity(CASHIER);
    await expect(f.record('ACCOUNT', { name: 'Unauthorized bank', kind: 'BANK' })).rejects.toThrow(/permission/);
  });

  it('loads customer, supplier and booking-provider selections without SQL name collisions', async () => {
    const buyer = await f.record('PARTY', { name: 'Customer', customer: true });
    const supplier = await f.record('PARTY', { name: 'Supplier', supplier: true });
    expect((await f.rpc('finance_workspace', [FINANCE_SHOP, 'PARTIES', '{}'])).rows[0].id).toBe(buyer.id);
    expect((await f.rpc('finance_workspace', [FINANCE_SHOP, 'PARTIES', '{"supplier":true}'])).rows[0].id).toBe(supplier.id);
    await f.identity(CASHIER);
    const providers = await f.rpc('finance_workspace', [FINANCE_SHOP, 'PROVIDERS', '{}']);
    expect(providers.rows[0]).toMatchObject({ id: supplier.id, name: supplier.name, phone: '' });
  });

  it('archives zero balances, prevents nonzero closure and keeps the last cash drawer', async () => {
    const wallet = await f.record('ACCOUNT', { name: 'Spare wallet', kind: 'WALLET' });
    const archived = await update('ACCOUNT', wallet, { name: wallet.name, active: false });
    expect(archived.active).toBe(false);
    await update('ACCOUNT', archived, { name: wallet.name, active: true });
    const cash = (await f.rpc('finance_workspace', [FINANCE_SHOP, 'ACCOUNTS', '{}'])).rows.find((a: { code: string }) => a.code === '1000');
    await expect(update('ACCOUNT', cash, { name: cash.name, active: false })).rejects.toThrow(/at least one active cash/);
    await f.activate();
    await expect(update('ACCOUNT', cash, { name: cash.name, active: false })).rejects.toThrow(/remaining balance/);
  });

  it('keeps billed credit terms unchanged and blocks archiving unpaid customers or stocked goods', async () => {
    const party = await f.record('PARTY', { name: 'Regular customer', customer: true, termsDays: 3 });
    const service = await f.record('ITEM', { name: 'Typing', kind: 'SERVICE' });
    const paper = await f.record('ITEM', { name: 'A4', kind: 'PAPER' });
    await f.activate();
    const sale = await f.trade('SALE', { partyId: party.id, lines: [{ itemId: service.id, quantity: '1', rateMinor: '500' }] });
    await update('PARTY', party, { name: 'Updated customer', termsDays: 10 });
    const saved = (await f.admin('SELECT * FROM finance_parties WHERE id=$1', [party.id]))[0];
    await expect(update('PARTY', saved, { name: saved.name, active: false })).rejects.toThrow(/party balance/);
    expect((await f.admin('SELECT due_date::TEXT due FROM finance_documents WHERE id=$1', [sale.id]))[0].due).toBe('2026-12-07');
    await f.control('STOCK_ADJUST', { reason: 'Verified count', lines: [{ itemId: paper.id, quantity: '10', direction: 'IN', valueMinor: '100' }] });
    await expect(update('ITEM', paper, { name: paper.name, priceMinor: '0', active: false })).rejects.toThrow(/stock on hand/);
  });

  it('pages documents by posting sequence even when timestamps coincide', async () => {
    await f.activate();
    const first = await f.control('CAPITAL', { amountMinor: '100', payments: [{ accountId: await f.account('1000'), amountMinor: '100' }] });
    const second = await f.control('CAPITAL', { amountMinor: '200', payments: [{ accountId: await f.account('1000'), amountMinor: '200' }] });
    const page = await f.rpc('finance_workspace', [FINANCE_SHOP, 'DOCUMENTS', JSON.stringify({ limit: 1 })]);
    expect(page.rows[0].id).toBe(second.id); expect(page.hasMore).toBe(true);
    const next = await f.rpc('finance_workspace', [FINANCE_SHOP, 'DOCUMENTS', JSON.stringify({ limit: 1, afterId: second.id })]);
    expect(next.rows[0].id).toBe(first.id);
  });
});

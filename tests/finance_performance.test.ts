// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DAY, FINANCE_SHOP, financeDatabase } from './fixtures/financeDatabase';

describe('period performance follows dated postings and discloses bounded detail', () => {
  let f: Awaited<ReturnType<typeof financeDatabase>>;
  beforeEach(async () => { f = await financeDatabase(); await f.activate(); });
  afterEach(async () => { await f?.close(); });
  const report = (from: string, to = DAY) => f.rpc('finance_report', [FINANCE_SHOP, from, to]);
  const reverse = (id: string) => f.rpc('finance_reverse', [FINANCE_SHOP, crypto.randomUUID(), JSON.stringify({ businessDate: DAY, referenceId: id, reason: 'Verified correction' })]);

  it('recognizes sales, return and reversal revenue on their actual posting dates', async () => {
    const item = await f.record('ITEM', { name: 'Stamp paper', kind: 'GOODS' }), vendor = await f.record('PARTY', { name: 'Supplier', supplier: true }), cash = await f.account('1000');
    await f.trade('PURCHASE', { businessDate: '2026-12-02', partyId: vendor.id, lines: [{ itemId: item.id, quantity: '10', rateMinor: '100' }] });
    const sale = await f.trade('SALE', { businessDate: '2026-12-02', lines: [{ itemId: item.id, quantity: '2', rateMinor: '500' }], payments: [{ accountId: cash, amountMinor: '1000' }] });
    const line = (await f.admin('SELECT id FROM finance_document_lines WHERE document_id=$1', [sale.id]))[0];
    const returned = await f.rpc('finance_post_return', [FINANCE_SHOP, crypto.randomUUID(), 'SALE_RETURN', JSON.stringify({ businessDate: '2026-12-03', referenceId: sale.id, reason: 'One item returned', lines: [{ lineId: line.id, quantity: '1' }], payments: [{ accountId: cash, amountMinor: '500' }] })]);
    await reverse(returned.id);
    expect((await report('2026-12-02', '2026-12-03')).performance.rows[0]).toMatchObject({ salesMinor: '500', stockCostMinor: '100', quantity: '1.000000' });
    expect((await report(DAY)).performance.rows[0]).toMatchObject({ salesMinor: '500', stockCostMinor: '100' });
    await reverse(sale.id);
    const all = await report('2026-12-01'); expect(all.performance.rows[0]).toMatchObject({ salesMinor: '0', stockCostMinor: '0' });
    expect(all.profitMinor).toBe('0'); expect(all.reconciliation.inventoryDifferenceMinor).toBe('0');
  });

  it('marks stock detail incomplete without truncating control-account totals', async () => {
    await f.admin("INSERT INTO finance_items(organization_id,name,kind,unit) SELECT $1,'Item '||n,'GOODS','piece' FROM generate_series(1,1001) n", [FINANCE_SHOP]);
    const result = await report(DAY);
    expect(result.stock).toHaveLength(1000); expect(result.detailCompleteness.stock).toBe(false);
    expect(result.detailCompleteness.partyBalances).toBe(true); expect(result.performance).toEqual({ complete: true, rows: [] });
    expect(result.reconciliation.inventoryDifferenceMinor).toBe('0');
  });
});

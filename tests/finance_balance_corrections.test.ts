// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CASHIER, DAY, FINANCE_SHOP, financeDatabase } from './fixtures/financeDatabase';

describe('owner balance corrections preserve source subledgers', () => {
  let f: Awaited<ReturnType<typeof financeDatabase>>;
  beforeEach(async () => { f = await financeDatabase(); });
  afterEach(async () => { await f?.close(); });
  const adjust = (kind: string, referenceId: string, amountMinor: string, extra = {}, operation = crypto.randomUUID()) => f.rpc('finance_adjust_balance', [FINANCE_SHOP, operation, kind, JSON.stringify({ businessDate: DAY, referenceId, amountMinor, reason: 'Verified owner correction', verified: true, waiverConfirmed: true, ...extra })]);
  const reverse = (id: string) => f.rpc('finance_reverse', [FINANCE_SHOP, crypto.randomUUID(), JSON.stringify({ businessDate: DAY, referenceId: id, reason: 'Correct the owner adjustment' })]);
  const report = () => f.rpc('finance_report', [FINANCE_SHOP, '2026-12-01', DAY]);

  it('reduces an unpaid sale with bad-debt expense and can reverse the credit without rewriting the bill', async () => {
    const buyer = await f.record('PARTY', { name: 'Customer', customer: true }), item = await f.record('ITEM', { name: 'Typing', kind: 'SERVICE' }); await f.activate();
    const sale = await f.trade('SALE', { partyId: buyer.id, lines: [{ itemId: item.id, quantity: '1', rateMinor: '1000' }] });
    const operation = crypto.randomUUID(), credit = await adjust('BALANCE_CREDIT', sale.id, '300', {}, operation);
    expect(await adjust('BALANCE_CREDIT', sale.id, '300', {}, operation)).toEqual(credit);
    expect((await report()).profitMinor).toBe('700');
    expect((await report()).aging.rows[0].outstandingMinor).toBe('700');
    await expect(adjust('BALANCE_CREDIT', sale.id, '701')).rejects.toThrow(/exceeds this unpaid/);
    await expect(reverse(sale.id)).rejects.toThrow(/dependent payments/);
    await reverse(credit.id); expect((await report()).profitMinor).toBe('1000');
    expect((await f.admin('SELECT total_paisa::TEXT amount FROM finance_documents WHERE id=$1', [sale.id]))[0].amount).toBe('1000');
    expect((await report()).reconciliation.receivablesDifferenceMinor).toBe('0');
    await f.identity(CASHIER); await expect(adjust('BALANCE_CREDIT', sale.id, '1')).rejects.toThrow(/permission/);
  });

  it('corrects opening equity separately from profit and tracks increases as additional collectible opening bills', async () => {
    const buyer = await f.record('PARTY', { name: 'Opening customer', customer: true });
    await f.control('OPENING', { businessDate: '2026-12-01', verified: true, legacyReviewed: true, journal: [
      { accountId: await f.account('1100'), partyId: buyer.id, amountMinor: '5000', dueDate: '2026-12-02' },
      { accountId: await f.account('3000'), amountMinor: '-5000' },
    ] });
    const original = (await f.admin("SELECT id FROM finance_documents WHERE kind='OPENING_AR'"))[0];
    await adjust('OPENING_CORRECTION', original.id, '1000');
    const increase = await adjust('OPENING_CORRECTION', original.id, '2000', { increase: true });
    const extra = (await f.admin('SELECT id FROM finance_documents WHERE reference_id=$1', [increase.id]))[0];
    expect((await report()).profitMinor).toBe('0');
    expect((await report()).aging.rows.map((row: { outstandingMinor: string }) => row.outstandingMinor).sort()).toEqual(['2000','4000']);
    await f.payment('RECEIPT', { partyId: buyer.id, amountMinor: '1000', payments: [{ accountId: await f.account('1000'), amountMinor: '1000' }], allocations: [{ invoiceId: extra.id, amountMinor: '1000' }] });
    await expect(reverse(increase.id)).rejects.toThrow(/dependent payments/);
    await expect(adjust('OPENING_CORRECTION', extra.id, '1001')).rejects.toThrow(/exceeds this unpaid/);
    expect((await report()).reconciliation.receivablesDifferenceMinor).toBe('0');
  });

  it('releases a waived supplier debt as other income while leaving stock carrying cost intact', async () => {
    const supplier = await f.record('PARTY', { name: 'Supplier', supplier: true }), item = await f.record('ITEM', { name: 'Pens', kind: 'GOODS' }); await f.activate();
    const purchase = await f.trade('PURCHASE', { partyId: supplier.id, lines: [{ itemId: item.id, quantity: '10', rateMinor: '100' }] });
    await adjust('BALANCE_CREDIT', purchase.id, '200');
    const result = await report(); expect(result.profitMinor).toBe('200'); expect(result.stock[0].valueMinor).toBe('1000');
    expect(result.reconciliation.payablesDifferenceMinor).toBe('0');
  });
});

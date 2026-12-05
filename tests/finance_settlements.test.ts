// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CASHIER, DAY, FINANCE_SHOP, financeDatabase } from './fixtures/financeDatabase';

describe('source-linked returns and operational accounting', () => {
  let f: Awaited<ReturnType<typeof financeDatabase>>;
  beforeEach(async () => { f = await financeDatabase('2026-11-01'); });
  afterEach(async () => { await f?.close(); });
  const person = (supplier = false) => f.record('PARTY', { name: supplier ? 'Supplier' : 'Customer', supplier, customer: !supplier });
  const service = () => f.record('ITEM', { name: 'Typing', kind: 'SERVICE', priceMinor: '1000' });
  const query = (section: string, args = {}) => f.rpc('finance_workspace', [FINANCE_SHOP, section, JSON.stringify(args)]);
  const report = (from = '2026-11-01', to = DAY) => f.rpc('finance_report', [FINANCE_SHOP, from, to]);
  const postReturn = (kind: string, payload: object) => f.rpc('finance_post_return', [FINANCE_SHOP, crypto.randomUUID(), kind, JSON.stringify({ businessDate: DAY, reason: 'Customer returned unused goods', ...payload })]);
  const reverse = (id: string) => f.rpc('finance_reverse', [FINANCE_SHOP, crypto.randomUUID(), JSON.stringify({ businessDate: DAY, referenceId: id, reason: 'Confirmed entry error' })]);
  const period = (kind: string, payload: object) => f.rpc('finance_period_control', [FINANCE_SHOP, crypto.randomUUID(), kind, JSON.stringify({ businessDate: DAY, ...payload })]);
  const assertReconciled = async () => expect((await report()).reconciliation).toEqual({ inventoryDifferenceMinor: '0', receivablesDifferenceMinor: '0', payablesDifferenceMinor: '0' });

  it('returns the original issue cost and credits source debt before creating usable customer credit', async () => {
    const buyer = await person(), vendor = await person(true);
    const item = await f.record('ITEM', { name: 'Stationery', kind: 'GOODS' });
    await f.activate();
    await f.trade('PURCHASE', { partyId: vendor.id, lines: [{ itemId: item.id, quantity: '10', rateMinor: '100' }] });
    const sale = await f.trade('SALE', { partyId: buyer.id, lines: [{ itemId: item.id, quantity: '4', rateMinor: '500' }], payments: [{ accountId: await f.account('1000'), amountMinor: '1000' }] });
    const line = (await query('DOCUMENT', { id: sale.id })).lines[0];
    await f.trade('PURCHASE', { partyId: vendor.id, lines: [{ itemId: item.id, quantity: '10', rateMinor: '300' }] });
    await postReturn('SALE_RETURN', { referenceId: sale.id, lines: [{ lineId: line.id, quantity: '3' }] });
    const stock = (await query('ITEMS')).rows[0];
    expect(stock.quantity).toBe('19.000000'); expect(stock.valueMinor).toBe('3900');
    expect((await query('OPEN_INVOICES', { partyId: buyer.id })).rows).toHaveLength(0);
    const typing = await service();
    await f.trade('SALE', { partyId: buyer.id, lines: [{ itemId: typing.id, quantity: '1', rateMinor: '500' }], applyAdvanceMinor: '500' });
    await expect(f.trade('SALE', { partyId: buyer.id, lines: [{ itemId: typing.id, quantity: '1', rateMinor: '1' }], applyAdvanceMinor: '1' })).rejects.toThrow(/Not enough/);
    await expect(postReturn('SALE_RETURN', { referenceId: sale.id, lines: [{ lineId: line.id, quantity: '2' }] })).rejects.toThrow(/unreturned/);
    await assertReconciled();
  });

  it('does not turn a cash refund into a second available customer advance', async () => {
    const buyer = await person(), item = await service(); await f.activate();
    const sale = await f.trade('SALE', { partyId: buyer.id, lines: [{ itemId: item.id, quantity: '1', rateMinor: '1000' }], payments: [{ accountId: await f.account('1000'), amountMinor: '1000' }] });
    const line = (await query('DOCUMENT', { id: sale.id })).lines[0];
    await postReturn('SALE_RETURN', { referenceId: sale.id, lines: [{ lineId: line.id, quantity: '1' }], payments: [{ accountId: await f.account('1000'), amountMinor: '1000' }] });
    await expect(f.trade('SALE', { partyId: buyer.id, lines: [{ itemId: item.id, quantity: '1', rateMinor: '1000' }], applyAdvanceMinor: '1000' })).rejects.toThrow(/Not enough/);
    await assertReconciled();
  });

  it('values supplier returns at current carrying cost and records the price difference explicitly', async () => {
    const vendor = await person(true), item = await f.record('ITEM', { name: 'Paper A4', kind: 'PAPER', unit: 'sheet' }); await f.activate();
    const purchase = await f.trade('PURCHASE', { partyId: vendor.id, lines: [{ itemId: item.id, quantity: '10', rateMinor: '100' }] });
    await f.trade('PURCHASE', { partyId: vendor.id, lines: [{ itemId: item.id, quantity: '10', rateMinor: '300' }] });
    const line = (await query('DOCUMENT', { id: purchase.id })).lines[0];
    await postReturn('PURCHASE_RETURN', { referenceId: purchase.id, lines: [{ lineId: line.id, quantity: '5' }] });
    const snapshot = await report();
    expect(snapshot.trialBalance.find((a: any) => a.code === '5030').balanceMinor).toBe('500');
    expect(snapshot.stock[0].valueMinor).toBe('3000'); await assertReconciled();
  });

  it('settles the ticket provider against its own payable without counting provider money as revenue', async () => {
    const vendor = await person(true); await f.activate();
    await f.trade('AGENCY', { providerId: vendor.id, providerMinor: '500000', feeMinor: '10000', payments: [{ accountId: await f.account('1000'), amountMinor: '510000' }] });
    const payable = (await query('OPEN_INVOICES', { supplier: true, partyId: vendor.id })).rows[0];
    expect(payable.kind).toBe('AGENCY_AP'); expect(payable.outstandingMinor).toBe('500000');
    await f.payment('PAYMENT', { partyId: vendor.id, amountMinor: '500000', payments: [{ accountId: await f.account('1000'), amountMinor: '500000' }], allocations: [{ invoiceId: payable.id, amountMinor: '500000' }] });
    expect((await report()).profitMinor).toBe('10000'); await assertReconciled();
  });

  it('tracks a paid provider refund as recoverable credit and prevents refunding the same booking twice', async () => {
    const vendor = await person(true); await f.activate();
    const booking = await f.trade('AGENCY', { providerId: vendor.id, providerMinor: '500000', feeMinor: '10000', payments: [{ accountId: await f.account('1000'), amountMinor: '510000' }] });
    const payable = (await query('OPEN_INVOICES', { supplier: true })).rows[0];
    await f.payment('PAYMENT', { partyId: vendor.id, amountMinor: '500000', payments: [{ accountId: await f.account('1000'), amountMinor: '500000' }], allocations: [{ invoiceId: payable.id, amountMinor: '500000' }] });
    const refund = { businessDate: DAY, referenceId: booking.id, providerRefundMinor: '400000', feeRefundMinor: '0', providerConfirmed: true, reason: 'Confirmed cancellation less provider fee', payments: [{ accountId: await f.account('1000'), amountMinor: '400000' }] };
    await expect(f.rpc('finance_refund_booking', [FINANCE_SHOP, crypto.randomUUID(), JSON.stringify(refund)])).rejects.toThrow(/funds are insufficient/);
    await f.control('CAPITAL', { amountMinor: '300000', payments: [{ accountId: await f.account('1000'), amountMinor: '300000' }] });
    await f.rpc('finance_refund_booking', [FINANCE_SHOP, crypto.randomUUID(), JSON.stringify(refund)]);
    await expect(f.rpc('finance_refund_booking', [FINANCE_SHOP, crypto.randomUUID(), JSON.stringify(refund)])).rejects.toThrow(/exceeds/);
    await f.payment('SUPPLIER_REFUND', { partyId: vendor.id, amountMinor: '400000', reason: 'Provider refunded the booking', payments: [{ accountId: await f.account('1000'), amountMinor: '400000' }] });
    await expect(f.payment('SUPPLIER_REFUND', { partyId: vendor.id, amountMinor: '1', reason: 'Duplicate', payments: [{ accountId: await f.account('1000'), amountMinor: '1' }] })).rejects.toThrow(/Not enough/);
    await assertReconciled();
  });

  it('blocks dependent reversals, then restores credit and stock through immutable counter entries', async () => {
    const buyer = await person(), vendor = await person(true), item = await f.record('ITEM', { name: 'Stamp paper', kind: 'GOODS' }); await f.activate();
    const purchase = await f.trade('PURCHASE', { partyId: vendor.id, lines: [{ itemId: item.id, quantity: '2', rateMinor: '100' }] });
    const sale = await f.trade('SALE', { partyId: buyer.id, lines: [{ itemId: item.id, quantity: '1', rateMinor: '500' }] });
    const payment = await f.payment('RECEIPT', { partyId: buyer.id, amountMinor: '500', payments: [{ accountId: await f.account('1000'), amountMinor: '500' }], allocations: [{ invoiceId: sale.id, amountMinor: '500' }] });
    await expect(reverse(sale.id)).rejects.toThrow(/dependent payments/);
    await expect(reverse(purchase.id)).rejects.toThrow(/Later stock/);
    await reverse(payment.id); await reverse(sale.id); await reverse(purchase.id);
    expect((await query('ITEMS')).rows[0].quantity).toBe('0.000000'); await assertReconciled();
    expect(await f.admin("SELECT count(*)::int n FROM finance_documents WHERE kind='REVERSAL'")).toEqual([{ n: 3 }]);
    await expect(f.admin('DELETE FROM finance_documents WHERE id=$1', [sale.id])).rejects.toThrow(/immutable/);
  });

  it('uses a job deposit once and requires a fresh version to deliver work', async () => {
    const buyer = await person(), item = await service(); await f.activate();
    const job = await f.record('JOB', { partyId: buyer.id, title: 'Rent agreement', dueDate: DAY });
    await f.payment('RECEIPT', { partyId: buyer.id, jobId: job.id, amountMinor: '500', payments: [{ accountId: await f.account('1000'), amountMinor: '500' }] });
    const sale = await f.trade('SALE', { partyId: buyer.id, jobId: job.id, jobVersion: job.version, lines: [{ itemId: item.id, quantity: '1', rateMinor: '1000' }], applyAdvanceMinor: '500' });
    expect((await query('JOBS')).rows[0].status).toBe('DELIVERED');
    await expect(f.trade('SALE', { partyId: buyer.id, jobId: job.id, jobVersion: job.version, lines: [{ itemId: item.id, quantity: '1', rateMinor: '1000' }] })).rejects.toThrow(/Job changed/);
    await reverse(sale.id); expect((await query('JOBS')).rows[0].status).toBe('READY');
    const reloaded = (await query('JOBS')).rows[0];
    await f.trade('SALE', { partyId: buyer.id, jobId: job.id, jobVersion: reloaded.version, lines: [{ itemId: item.id, quantity: '1', rateMinor: '500' }], applyAdvanceMinor: '500' });
    await assertReconciled();
  });

  it('hides costs and supplier documents from cashiers and rechecks revoked membership on reads', async () => {
    await f.record('ITEM', { name: 'Private stock cost', kind: 'GOODS' }); await f.activate();
    await f.identity(CASHIER);
    expect((await query('ITEMS')).rows[0]).not.toHaveProperty('valueMinor');
    await f.record('PARTY', { name: 'Walk-in regular', customer: true });
    await expect(query('PARTIES', { supplier: true })).rejects.toThrow(/permission/);
    await expect(report()).rejects.toThrow(/permission/);
    await f.admin('UPDATE organization_members SET is_active=false WHERE user_id=$1', [CASHIER]);
    await expect(query('STATUS')).rejects.toThrow(/membership/);
  });

  it('refunds a cancelled job deposit before allowing cancellation', async () => {
    const buyer = await person(); await f.activate();
    const job = await f.record('JOB', { partyId: buyer.id, title: 'Customer cancelled typing' });
    await f.payment('RECEIPT', { partyId: buyer.id, jobId: job.id, amountMinor: '500', payments: [{ accountId: await f.account('1000'), amountMinor: '500' }] });
    const cancel = () => f.rpc('finance_save_record', [FINANCE_SHOP, 'JOB', job.id, job.version, JSON.stringify({ title: job.title, partyId: buyer.id, status: 'CANCELLED' })]);
    await expect(cancel()).rejects.toThrow(/Resolve this job advance/);
    await f.payment('CUSTOMER_REFUND', { partyId: buyer.id, jobId: job.id, amountMinor: '500', reason: 'Customer cancelled', payments: [{ accountId: await f.account('1000'), amountMinor: '500' }] });
    expect((await cancel()).status).toBe('CANCELLED'); await assertReconciled();
  });

  it('requires reconciled daily checks, closes a month, rejects backdated writes and audits reopening', async () => {
    await f.activate();
    await expect(period('DAY_CHECK', { businessDate: '2026-11-01', paperReviewed: true })).rejects.toThrow(/Recount cash/);
    await f.control('CASH_COUNT', { businessDate: '2026-11-01', counts: [{ accountId: await f.account('1000'), countedMinor: '100000' }] });
    await period('DAY_CHECK', { businessDate: '2026-11-01', paperReviewed: true });
    expect((await report()).provisional).toBe(false);
    const close = await period('MONTH_CLOSE', { businessDate: '2026-11-30', bankReviewed: true });
    await expect(f.control('EXPENSE', { businessDate: '2026-11-05', amountMinor: '100', payments: [{ accountId: await f.account('1000'), amountMinor: '100' }] })).rejects.toThrow(/month is closed/);
    await period('REOPEN', { businessDate: '2026-11-30', reason: 'Correct supplier invoice' });
    expect((await query('PERIODS')).rows).toEqual([{ month: '2026-11-01', closed: false }]);
    expect(close.kind).toBe('MONTH_CLOSE');
  });
});

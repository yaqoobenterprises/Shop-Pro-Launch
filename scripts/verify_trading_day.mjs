import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// Shared acceptance scenario, executed against embedded PostgreSQL and actual isolated Auth/PostgREST.
// The caller supplies an empty, initialized synthetic shop; this file never discovers hosted credentials.
export async function verifyTradingDay(rpc, shop, date) {
  const call = (name, args = {}) => rpc(name, { p_org: shop, ...args });
  const record = (kind, data) => call('finance_save_record', { p_kind: kind, p_id: null, p_version: null, p_data: data });
  const query = (section, query = {}) => call('finance_workspace', { p_section: section, p_query: query });
  const command = (endpoint, kind, payload) => call(endpoint, { p_operation: randomUUID(), p_kind: kind, p_payload: { businessDate: date, ...payload } });
  const trade = (kind, payload) => command('finance_post_trade', kind, payload);
  const payment = (kind, payload) => command('finance_post_payment', kind, payload);
  const control = (kind, payload) => command('finance_post_control', kind, payload);
  const accounts = (await query('ACCOUNTS')).rows;
  const account = code => accounts.find(a => a.code === code).id;
  const paid = amountMinor => [{ accountId: account('1000'), amountMinor }];
  const buyer = await record('PARTY', { name: 'Day customer', customer: true });
  const supplier = await record('PARTY', { name: 'Day paper supplier', supplier: true });
  const provider = await record('PARTY', { name: 'Day ticket provider', supplier: true });
  const lender = await record('PARTY', { name: 'Day lender', supplier: true });
  const jobCustomer = await record('PARTY', { name: 'Day job customer', customer: true });
  const paper = await record('ITEM', { name: 'Day A4 paper', kind: 'PAPER', unit: 'sheet' });
  const stamp = await record('ITEM', { name: 'Day stamp paper', kind: 'GOODS', unit: 'sheet' });
  const copies = await record('ITEM', { name: 'Day photocopying', kind: 'SERVICE', unit: 'page' });
  const typing = await record('ITEM', { name: 'Day typing', kind: 'SERVICE', unit: 'job' });
  await control('OPENING', {
    verified: true, legacyReviewed: true,
    journal: [
      { accountId: account('1000'), amountMinor: '1000000' },
      { accountId: account('1010'), amountMinor: '2000000' },
      { accountId: account('1100'), partyId: buyer.id, amountMinor: '100000' },
      { accountId: account('2000'), partyId: supplier.id, amountMinor: '-200000' },
      { accountId: account('2200'), partyId: lender.id, amountMinor: '-1000000' },
      { accountId: account('3000'), amountMinor: '-5500000' },
    ],
    stock: [{ itemId: paper.id, quantity: '100', valueMinor: '100000' }, { itemId: stamp.id, quantity: '10', valueMinor: '500000' }],
    assets: [{ name: 'Day printer', acquisitionDate: date, costMinor: '3000000', depreciationMinor: '0' }],
  });
  const purchase = await trade('PURCHASE', { partyId: supplier.id, lines: [{ itemId: paper.id, quantity: '100', rateMinor: '1200' }], payments: paid('40000') });
  const walkIn = await trade('SALE', { lines: [{ itemId: paper.id, quantity: '10', rateMinor: '1500' }, { itemId: copies.id, quantity: '20', rateMinor: '500' }], payments: paid('25000') });
  const credit = await trade('SALE', { partyId: buyer.id, lines: [{ itemId: stamp.id, quantity: '1', rateMinor: '60000' }, { itemId: typing.id, quantity: '1', rateMinor: '40000' }], payments: paid('60000') });
  await payment('RECEIPT', { partyId: buyer.id, amountMinor: '20000', payments: paid('20000'), allocations: [{ invoiceId: credit.id, amountMinor: '20000' }] });
  await payment('PAYMENT', { partyId: supplier.id, amountMinor: '30000', payments: paid('30000'), allocations: [{ invoiceId: purchase.id, amountMinor: '30000' }] });
  const job = await record('JOB', { title: 'Day agreement job', partyId: jobCustomer.id });
  await payment('RECEIPT', { partyId: jobCustomer.id, jobId: job.id, amountMinor: '50000', payments: paid('50000') });
  await trade('AGENCY', { providerId: provider.id, providerMinor: '270000', feeMinor: '30000', description: 'Day ticket', payments: paid('300000') });
  const providerBill = (await query('OPEN_INVOICES', { supplier: true, partyId: provider.id })).rows[0];
  assert.equal(providerBill.kind, 'AGENCY_AP');
  await payment('PAYMENT', { partyId: provider.id, amountMinor: '270000', payments: paid('270000'), allocations: [{ invoiceId: providerBill.id, amountMinor: '270000' }] });
  await control('EXPENSE', { amountMinor: '10000', reason: 'Day electricity', payments: paid('10000') });
  await control('DRAWING', { amountMinor: '20000', reason: 'Day owner drawing', payments: paid('20000') });
  await control('LOAN_OUT', { partyId: lender.id, amountMinor: '110000', interestMinor: '10000', payments: paid('110000') });
  const originalLine = (await query('DOCUMENT', { id: walkIn.id })).lines.find(line => line.description === 'Day A4 paper');
  await command('finance_post_return', 'SALE_RETURN', { referenceId: walkIn.id, reason: 'Day unused sheet returned', lines: [{ lineId: originalLine.id, quantity: '1' }], payments: paid('1500') });
  await control('STOCK_USE', { reason: 'Day printing consumption, excluding sold/customer paper', lines: [{ itemId: paper.id, quantity: '20' }] });
  const result = await call('finance_report', { p_from: date, p_to: date });
  const balance = code => result.trialBalance.find(row => row.code === code).balanceMinor;
  assert.equal(result.profitMinor, '51600');
  assert.equal(balance('1000'), '973500'); assert.equal(balance('1010'), '2000000');
  assert.equal(balance('1200'), '638100'); assert.equal(balance('1500'), '3000000');
  assert.equal(balance('1100'), '120000'); assert.equal(balance('2000'), '-250000');
  assert.equal(balance('2100'), '-50000'); assert.equal(balance('2200'), '-900000');
  const total = kind => result.trialBalance.filter(a => a.kind === kind).reduce((n, a) => n + BigInt(a.balanceMinor), 0n);
  assert.equal(total('ASSET'), 6731600n); assert.equal(total('LIABILITY'), -1200000n);
  assert.equal(-total('EQUITY') - total('INCOME') - total('EXPENSE'), 5531600n);
  assert.equal(result.trialBalance.reduce((n, a) => n + BigInt(a.balanceMinor), 0n), 0n);
  assert.equal(-total('INCOME'), 153500n); assert.equal(total('EXPENSE'), 101900n);
  assert.deepEqual(result.reconciliation, { inventoryDifferenceMinor: '0', receivablesDifferenceMinor: '0', payablesDifferenceMinor: '0' });
  assert.equal(result.stock.find(row => row.id === paper.id).quantity, '171.000000');
  assert.equal(result.stock.find(row => row.id === paper.id).valueMinor, '188100');
  assert.equal(result.stock.find(row => row.id === stamp.id).quantity, '9.000000');
  assert.equal(result.stock.find(row => row.id === stamp.id).valueMinor, '450000');
  assert.equal(result.aging.rows.find(row => row.id === credit.id).outstandingMinor, '20000');
  assert.equal(result.aging.rows.find(row => row.id === purchase.id).outstandingMinor, '50000');
  assert.equal(result.aging.rows.some(row => row.partyId === provider.id), false);
  assert.equal(result.provisional, true);
  await control('CASH_COUNT', { counts: [{ accountId: account('1000'), countedMinor: '973500' }] });
  await command('finance_period_control', 'DAY_CHECK', { paperReviewed: true });
  assert.equal((await call('finance_report', { p_from: date, p_to: date })).provisional, false);
  return { cashMinor: '973500', inventoryMinor: '638100', receivablesMinor: '120000', payablesMinor: '250000', profitMinor: '51600' };
}

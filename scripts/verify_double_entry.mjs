import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

function data({ data: result, error }) {
  assert.equal(error, null, error?.message);
  return result;
}

export async function verifyDoubleEntry({ client, outsider, shop, account, item, sale, day }) {
  const from = day.slice(0, 4) + '-01-01';
  const read = async options => data(await client.rpc('shop_accounting_read', {
    p_org: shop, p_query: { from, to: day, ...options },
  }));

  const journal = async code => (await read({ mode: 'journal', account: code })).rows;
  const balance = async () => data(await client.from('payment_accounts').select('balance_paisa').eq('id', account).single()).balance_paisa;
  const stockValue = async () => data(await client.from('inventory_items').select('quantity,value_paisa').eq('id', item).single());

  const verifyTrial = async () => {
    const result = (await read({ mode: 'trial' })).accounts;
    const total = field => result.reduce((sum, row) => sum + BigInt(row[field]), 0n);
    assert.equal(total('debitMinor'), total('creditMinor'));
    assert.equal(total('closingMinor'), 0n);
    const byCode = Object.fromEntries(result.map(row => [row.code, Number(row.closingMinor)]));
    assert.equal(byCode['money:' + account], await balance());
    assert.equal(byCode.INVENTORY, (await stockValue()).value_paisa);
    assert.equal(byCode.RECEIVABLES, 1500);
    assert.equal(byCode.PAYABLES, 0);
    assert.equal(byCode.CUSTOMER_ADVANCES, -200);
    assert.equal(byCode.SUPPLIER_ADVANCES, 100);
  };

  await verifyTrial();
  const performance = await read({ mode: 'performance' });
  assert.equal(BigInt(performance.netMinor), BigInt(performance.incomeMinor) - BigInt(performance.expenseMinor));
  assert(performance.buckets.length > 0);
  const receivables = await journal('RECEIVABLES');
  assert(receivables.some(row => row.sourceId === sale && row.debitCode === 'RECEIVABLES' && row.creditCode === 'SALES'));
  assert(receivables.every(row => row.creditCode === 'RECEIVABLES' || row.debitCode === 'RECEIVABLES'));
  assert.equal((await outsider.rpc('shop_accounting_read', { p_org: shop, p_query: { from, to: day } })).error?.code, '42501');
  assert.ok((await client.rpc('shop_accounting_read', { p_org: shop, p_query: { from: day, to: '1900-01-01' } })).error);

  const beforeStock = await stockValue();
  const beforeCash = await balance();
  const use = {
    target_shop: shop, document_key: randomUUID(),
    payload: {
      kind: 'use', business_date: day, note: 'Paper used for office samples',
      lines: [{ item_id: item, quantity: '2', unit_price_paisa: 0 }],
    },
  };
  assert.equal(data(await client.rpc('record_inventory_document', use)), use.document_key);
  assert.equal(data(await client.rpc('record_inventory_document', use)), use.document_key);
  assert.equal(Number((await stockValue()).quantity), Number(beforeStock.quantity) - 2);
  assert.equal(await balance(), beforeCash);
  const used = (await journal('STOCK_USED')).find(row => row.sourceId === use.document_key);
  assert(used);
  assert.equal(used.amountMinor, String(beforeStock.value_paisa - (await stockValue()).value_paisa));
  assert.equal(used.creditCode, 'INVENTORY');
  await verifyTrial();

  data(await client.rpc('reverse_inventory_document', {
    target_shop: shop, reversal_key: randomUUID(), target_document: use.document_key,
    reason: 'Wrong quantity', expected_payment_revision: 0,
  }));
  assert.deepEqual(await stockValue(), beforeStock);
  assert.equal(await balance(), beforeCash);
  assert((await journal('STOCK_USED')).some(row => row.debitCode === 'INVENTORY' && row.amountMinor === used.amountMinor));
  await verifyTrial();
  console.log('Verified balanced general ledger, cash and stock control reconciliation, party balances, stock use and reversal, and tenant isolation.');
}


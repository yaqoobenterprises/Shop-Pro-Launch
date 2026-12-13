import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

function data({ data: result, error }) {
  assert.equal(error, null, error?.message);
  return result;
}

export async function verifyDoubleEntry(fixture) {
  const { client, outsider, shop, account, item, sale, day } = fixture;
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
  const stockUse = data(await client.from('inventory_document_balances')
    .select('kind,stock_use').eq('id', use.document_key).single());
  assert.deepEqual(stockUse, { kind: 'count', stock_use: true });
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
  await verifySubsidiaries(fixture, read);
  await verifyTransfer(fixture, read);
}

async function verifySubsidiaries(fixture, read) {
  const { client, outsider, shop, account, customer, vendor, newCustomer, bill, sale, receipt, payment, day } = fixture;
  const subsidiary = (party, filters = {}, actor = client, organization = shop) => actor.rpc('shop_subledger_read', {
    p_org: organization, p_party: party, p_query: filters,
  });
  const ledger = async (party, filters) => data(await subsidiary(party, filters));
  const partyWrite = async (action, fields) => data(await client.rpc('party_write', {
    p_org: shop, p_operation: randomUUID(), p_action: action, p_data: fields,
  }));
  const verifyRunning = (rows, expected) => {
    let due = 0n, advance = 0n, cash = 0n;
    for (const row of [...rows].reverse()) {
      due += BigInt(row.dueChangeMinor);
      advance += BigInt(row.advanceChangeMinor);
      cash += BigInt(row.cashMinor);
      assert.equal(BigInt(row.runningDueMinor), due, 'Running due at ' + row.id);
      assert.equal(BigInt(row.runningAdvanceMinor), advance, 'Running advance at ' + row.id);
    }
    assert.deepEqual({ due, advance, cash }, expected);
  };

  const customerBook = await ledger(customer);
  const vendorBook = await ledger(vendor);
  const newCustomerBook = await ledger(newCustomer);
  assert.equal(customerBook.controlNumber, '1100');
  assert.equal(vendorBook.controlNumber, '2100');
  assert.equal(newCustomerBook.controlNumber, '1100');
  assert.match(customerBook.accountNumber, /^1100-\d{6,}$/);
  assert.match(vendorBook.accountNumber, /^2100-\d{6,}$/);
  assert.match(newCustomerBook.accountNumber, /^1100-\d{6,}$/);
  assert.notEqual(customerBook.accountNumber, newCustomerBook.accountNumber);
  verifyRunning(customerBook.rows, { due: 1500n, advance: 0n, cash: 700n });
  verifyRunning(vendorBook.rows, { due: 0n, advance: 100n, cash: 2100n });
  verifyRunning(newCustomerBook.rows, { due: 0n, advance: 200n, cash: 0n });
  assert(customerBook.rows.some(row => row.sourceId === sale && row.status === 'Partly settled'));
  assert(customerBook.rows.some(row => row.sourceId === receipt.payment_key && row.cashMinor === '700' && row.status === 'Applied'));
  assert(customerBook.rows.some(row => row.partyPaymentId === payment && row.cashMinor === '-1200'));
  assert(vendorBook.rows.some(row => row.sourceId === bill && row.status === 'Settled'));
  assert(vendorBook.rows.some(row => row.cashMinor === '1600' && row.status === 'Advance available'));
  assert(newCustomerBook.rows.some(row => row.creditDocumentId && row.dueChangeMinor === '500' && row.status === 'Settled'));

  const { date, recordedAt, eventOrder, documentOrder, id } = customerBook.rows[0];
  const rest = await ledger(customer, { after: { date, recordedAt, eventOrder, documentOrder, id } });
  assert.deepEqual(rest.rows, customerBook.rows.slice(1));

  const ownerCopy = data(await client.rpc('party_read', { p_org: shop, p_query: { partyId: customer } })).contact;
  assert.equal(ownerCopy.accountNumber, customerBook.accountNumber);
  const renamed = await partyWrite('EDIT', { id: customer, version: ownerCopy.version, name: 'Renamed fixture customer' });
  assert.equal(renamed.name, 'Renamed fixture customer');
  assert.equal(renamed.accountNumber, customerBook.accountNumber);
  assert.deepEqual(await ledger(customer), customerBook);

  // Reconcile each control to more than one party, including a nonzero payable.
  const openVendor = await partyWrite('CREATE', { kind: 'SUPPLIER', name: 'Open balance supplier', openingMinor: '3000', openingDirection: 'DUE', date: day });
  const openVendorBook = await ledger(openVendor.id);
  assert.notEqual(openVendorBook.accountNumber, vendorBook.accountNumber);
  verifyRunning(openVendorBook.rows, { due: 3000n, advance: 0n, cash: 0n });
  const chart = (await read({ mode: 'trial' })).accounts;
  const chartCodes = new Set(chart.map(row => row.accountNumber));
  assert.equal(chartCodes.size, chart.length);
  const cash = chart.find(row => row.code === 'money:' + account);
  assert.match(cash.accountNumber, /^1010-\d{6,}$/);
  for (const [code, controlNumber, sign, runningField, books] of [
    ['RECEIVABLES', '1100', 1n, 'runningDueMinor', [customerBook, newCustomerBook]],
    ['PAYABLES', '2100', -1n, 'runningDueMinor', [vendorBook, openVendorBook]],
    ['CUSTOMER_ADVANCES', '2150', -1n, 'runningAdvanceMinor', [customerBook, newCustomerBook]],
    ['SUPPLIER_ADVANCES', '1150', 1n, 'runningAdvanceMinor', [vendorBook, openVendorBook]],
  ]) {
    const control = chart.find(row => row.code === code);
    assert.equal(control.accountNumber, controlNumber);
    assert.equal(BigInt(control.closingMinor) * sign, books.reduce((total, book) => total + BigInt(book.rows[0][runningField]), 0n));
  }

  assert.equal((await subsidiary(customer, {}, outsider)).error?.code, '42501');
  assert.equal((await subsidiary(customer, { from: '2090-01-01', to: day })).error?.code, '22023');
  console.log('Verified stable and unique account codes, exact subsidiary running balances, settlements, tenant scope and reconciliation to four control accounts.');
}

async function verifyTransfer({ client, shop, userId, account, day }, read) {
  const second = randomUUID();
  data(await client.from('payment_accounts').insert({
    id: second, organization_id: shop, name: 'Fixture transfer source', type: 'BANK', opening_balance: 50,
    is_active: true, is_default: false,
  }).select('id').single());
  const cashAccount = async id => (await read({ mode: 'trial' })).accounts.find(row => row.code === 'money:' + id);
  const secondNumber = (await cashAccount(second)).accountNumber;
  const first = await cashAccount(account);
  assert.match(secondNumber, /^1010-\d{6,}$/);
  assert.notEqual(secondNumber, first.accountNumber);
  data(await client.from('payment_accounts').update({ name: 'Renamed transfer source' })
    .eq('organization_id', shop).eq('id', second).select('id').single());
  assert.equal((await cashAccount(second)).accountNumber, secondNumber);

  const transfer = randomUUID();
  data(await client.from('account_transfers').insert({
    id: transfer, idempotency_key: transfer, organization_id: shop, from_account_id: second, to_account_id: account,
    amount: 12.34, date: day, notes: 'Isolated transfer', created_by: userId,
  }).select('id').single());
  const matched = (await read({ mode: 'journal' })).rows.filter(row => row.sourceId === transfer);
  assert.equal(matched.length, 1);
  assert.equal(matched[0].amountMinor, '1234');
  assert.equal(matched[0].debitNumber, first.accountNumber);
  assert.equal(matched[0].creditNumber, secondNumber);
  assert.equal((await cashAccount(second)).closingMinor, '3766');
  assert.equal(BigInt((await cashAccount(account)).closingMinor), BigInt(first.closingMinor) + 1234n);
  console.log('Verified a transfer posts one balanced journal pair with both stable cash account numbers.');
}


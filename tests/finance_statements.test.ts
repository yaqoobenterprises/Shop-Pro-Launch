// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CASHIER, DAY, FINANCE_SHOP, financeDatabase, OUTSIDER } from './fixtures/financeDatabase';

describe('stable party statements and printable source documents', () => {
  let f: Awaited<ReturnType<typeof financeDatabase>>;
  beforeEach(async () => { f = await financeDatabase(); });
  afterEach(async () => { await f?.close(); });
  const statement = (mode: string, id: string, from = DAY) => f.rpc('finance_statement', [FINANCE_SHOP, mode, id, from, DAY]);
  const detail = (id: string) => f.rpc('finance_workspace', [FINANCE_SHOP, 'DOCUMENT', JSON.stringify({ id })]);

  it('shows collections once, keeps excess credit and reconciles the running cash and customer balance', async () => {
    const party = await f.record('PARTY', { name: 'Regular customer', customer: true });
    const service = await f.record('ITEM', { name: 'Agreement typing', kind: 'SERVICE' }); await f.activate();
    const cash = await f.account('1000');
    const sale = await f.trade('SALE', { partyId: party.id, lines: [{ itemId: service.id, quantity: '1', rateMinor: '1000' }], payments: [{ accountId: cash, amountMinor: '200' }] });
    const receipt = await f.payment('RECEIPT', { partyId: party.id, amountMinor: '1000', payments: [{ accountId: cash, amountMinor: '1000' }], allocations: [{ invoiceId: sale.id, amountMinor: '800' }] });
    await f.payment('CUSTOMER_REFUND', { partyId: party.id, reason: 'Return unused advance', amountMinor: '100', payments: [{ accountId: cash, amountMinor: '100' }] });
    const customer = await statement('CUSTOMER', party.id), account = await statement('ACCOUNT', cash);
    expect(customer).toMatchObject({ openingMinor: '0', closingMinor: '-100', complete: true, totalRows: '3' });
    expect(customer.rows.map((row: { balanceMinor: string }) => row.balanceMinor)).toEqual(['800', '-200', '-100']);
    expect(account.openingMinor).toBe('100000'); expect(account.closingMinor).toBe('101100');
    const printed = await detail(receipt.id);
    expect(printed).toMatchObject({ complete: true, partyName: party.name });
    expect(printed.allocations).toEqual([{ number: sale.number, amountMinor: '800' }]);
    expect((await detail(sale.id)).outstandingMinor).toBe('0');
    const report = await f.rpc('finance_report', [FINANCE_SHOP, DAY, DAY]); expect(report.profitMinor).toBe('1000');
  });

  it('shows fully paid walk-in-equivalent named bills with no debt and retains original return descriptions', async () => {
    const party = await f.record('PARTY', { name: 'Customer', customer: true });
    const service = await f.record('ITEM', { name: 'Affidavit typing', kind: 'SERVICE' }); await f.activate();
    const cash = await f.account('1000');
    const sale = await f.trade('SALE', { partyId: party.id, lines: [{ itemId: service.id, quantity: '2', rateMinor: '500' }], payments: [{ accountId: cash, amountMinor: '1000' }] });
    const line = (await detail(sale.id)).lines[0];
    const credit = await f.rpc('finance_post_return', [FINANCE_SHOP, crypto.randomUUID(), 'SALE_RETURN', JSON.stringify({ businessDate: DAY, referenceId: sale.id, reason: 'One cancelled copy', lines: [{ lineId: line.id, quantity: '1' }], payments: [{ accountId: cash, amountMinor: '500' }] })]);
    const customer = await statement('CUSTOMER', party.id); expect(customer.rows).toHaveLength(2); expect(customer.closingMinor).toBe('0');
    await f.identity(CASHIER);
    const printable = await detail(credit.id);
    expect(printable.lines[0]).toMatchObject({ description: 'Affidavit typing', quantity: '1.000000', totalMinor: '500' });
    expect(printable.lines[0]).not.toHaveProperty('costMinor');
    expect(printable.referenceNumber).toBe(sale.number);
    await expect(statement('ACCOUNT', cash)).rejects.toThrow(/permission/);
    expect((await statement('CUSTOMER', party.id)).closingMinor).toBe('0');
    await f.identity(OUTSIDER); await expect(statement('CUSTOMER', party.id)).rejects.toThrow(/membership/);
  });

  it('keeps supplier advances separate from amounts owed and includes prior events only in opening balance', async () => {
    const party = await f.record('PARTY', { name: 'Supplier', supplier: true });
    const item = await f.record('ITEM', { name: 'Paper', kind: 'PAPER' }); await f.activate();
    const cash = await f.account('1000');
    const purchase = await f.trade('PURCHASE', { businessDate: '2026-12-03', partyId: party.id, lines: [{ itemId: item.id, quantity: '10', rateMinor: '100' }] });
    await f.payment('PAYMENT', { partyId: party.id, amountMinor: '1200', payments: [{ accountId: cash, amountMinor: '1200' }], allocations: [{ invoiceId: purchase.id, amountMinor: '1000' }] });
    const supplier = await statement('SUPPLIER', party.id);
    expect(supplier.openingMinor).toBe('1000'); expect(supplier.closingMinor).toBe('-200');
    expect(supplier.rows).toHaveLength(1); expect(supplier.rows[0].movementMinor).toBe('-1200');
  });
});

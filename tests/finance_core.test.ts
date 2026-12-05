// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CASHIER, FINANCE_SHOP, financeDatabase, OWNER, OUTSIDER } from './fixtures/financeDatabase';

describe('new accounting core on real isolated PostgreSQL', () => {
  let f: Awaited<ReturnType<typeof financeDatabase>>;
  beforeEach(async () => { f = await financeDatabase(); });
  afterEach(async () => { await f?.close(); });
  const goods = () => f.record('ITEM', { name: 'Stamp paper 100', kind: 'GOODS', priceMinor: '500' });
  const service = () => f.record('ITEM', { name: 'Agreement typing', kind: 'SERVICE', priceMinor: '1000' });
  const supplier = () => f.record('PARTY', { name: 'Paper supplier', supplier: true });
  const customer = () => f.record('PARTY', { name: 'Regular customer', customer: true });
  const balances = () => f.admin('SELECT a.code,COALESCE(sum(l.amount_paisa),0)::TEXT balance FROM finance_accounts a LEFT JOIN finance_journal_lines l ON l.account_id=a.id WHERE a.organization_id=$1 GROUP BY a.code ORDER BY a.code', [FINANCE_SHOP]);

  it('does not activate existing shops or fabricate opening money during setup', async () => {
    expect(await f.admin('SELECT state FROM finance_settings')).toEqual([{ state: 'SETUP' }]);
    expect(await f.admin('SELECT count(*)::int n FROM finance_journal_lines')).toEqual([{ n: 0 }]);
    await expect(f.trade('SALE', { lines: [] })).rejects.toThrow(/activation state/);
    await f.activate();
    expect((await balances()).find(row => row.code === '1000').balance).toBe('100000');
    expect(await f.admin('SELECT state FROM finance_settings')).toEqual([{ state: 'ACTIVE' }]);
  });

  it('freezes historical writers on activation and preserves their records separately', async () => {
    await f.admin('INSERT INTO transactions(organization_id,type,business_date,amount_paisa) VALUES($1,$2,$3,$4)', [FINANCE_SHOP, 'income', '2026-11-30', '12345']);
    await f.activate();
    await expect(f.admin('UPDATE transactions SET amount_paisa=99999 WHERE organization_id=$1', [FINANCE_SHOP])).rejects.toThrow(/read-only after accounting cutover/);
    await expect(f.admin('DELETE FROM transactions WHERE organization_id=$1', [FINANCE_SHOP])).rejects.toThrow(/read-only after accounting cutover/);
    expect(await f.admin('SELECT amount_paisa::TEXT amount FROM transactions WHERE organization_id=$1', [FINANCE_SHOP])).toEqual([{ amount: '12345' }]);
  });

  it('keeps stock purchase, COGS, mixed service revenue and credit in one balanced transaction', async () => {
    const item = await goods(), typing = await service(), vendor = await supplier(), buyer = await customer();
    await f.activate();
    await f.trade('PURCHASE', { partyId: vendor.id, lines: [{ itemId: item.id, quantity: '10', rateMinor: '100' }] });
    await f.trade('PURCHASE', { partyId: vendor.id, lines: [{ itemId: item.id, quantity: '10', rateMinor: '200' }] });
    const sale = await f.trade('SALE', { partyId: buyer.id, lines: [
      { itemId: item.id, quantity: '5', rateMinor: '500' }, { itemId: typing.id, quantity: '1', rateMinor: '1000' },
    ], payments: [{ accountId: await f.account('1000'), amountMinor: '500' }] });
    expect(sale.totalMinor).toBe('3500');
    expect(await f.admin('SELECT quantity::TEXT qty,value_paisa::TEXT value FROM finance_items WHERE id=$1', [item.id]))
      .toEqual([{ qty: '15.000000', value: '2250' }]);
    const chart = await balances();
    expect(chart.find(row => row.code === '5000').balance).toBe('750');
    expect(chart.find(row => row.code === '1100').balance).toBe('3000');
    expect(chart.find(row => row.code === '2000').balance).toBe('-3000');
    expect(await f.admin('SELECT sum(amount_paisa)::TEXT net FROM finance_journal_lines')).toEqual([{ net: '0' }]);
  });

  it('preserves pack prices without rounding their base-unit rate before costing stock', async () => {
    const item = await f.record('ITEM', { name: 'Box of 12 pens', kind: 'GOODS', unit: 'pen', packQuantity: '12' }), vendor = await supplier(); await f.activate();
    const purchase = await f.trade('PURCHASE', { partyId: vendor.id, lines: [{ itemId: item.id, quantity: '1.000000', pack: true, rateMinor: '10000' }] });
    expect(purchase.totalMinor).toBe('10000');
    const lines = await f.admin('SELECT quantity::TEXT q,entered_quantity::TEXT entered,rate_paisa::TEXT rate,cost_paisa::TEXT cost FROM finance_document_lines WHERE document_id=$1', [purchase.id]);
    expect(lines).toEqual([{ q: '12.000000', entered: '1.000000', rate: '10000', cost: '10000' }]);
    await f.trade('SALE', { lines: [{ itemId: item.id, quantity: '11', rateMinor: '1000' }], payments: [{ accountId: await f.account('1000'), amountMinor: '11000' }] });
    await f.trade('SALE', { lines: [{ itemId: item.id, quantity: '1', rateMinor: '1000' }], payments: [{ accountId: await f.account('1000'), amountMinor: '1000' }] });
    expect((await balances()).find(row => row.code === '5000').balance).toBe('10000');
    expect(await f.admin('SELECT value_paisa::TEXT value FROM finance_items WHERE id=$1', [item.id])).toEqual([{ value: '0' }]);
  });

  it('returns the original receipt after a lost acknowledgement and rejects a changed intent', async () => {
    const item = await service(); await f.activate(); const key = crypto.randomUUID();
    const payload = { lines: [{ itemId: item.id, quantity: '1', rateMinor: '1000' }], payments: [{ accountId: await f.account('1000'), amountMinor: '1000' }] };
    const receipt = await f.trade('SALE', payload, key);
    expect(await f.trade('SALE', payload, key)).toEqual(receipt);
    await expect(f.trade('SALE', { ...payload, note: 'Changed' }, key)).rejects.toThrow(/different intent/);
    expect(await f.admin("SELECT count(*)::int n FROM finance_documents WHERE kind='SALE'")).toEqual([{ n: 1 }]);
  });

  it('rolls back journals, numbering and operation receipt when stock is insufficient', async () => {
    const item = await goods(); await f.activate();
    await expect(f.trade('SALE', { lines: [{ itemId: item.id, quantity: '1', rateMinor: '500' }], payments: [{ accountId: await f.account('1000'), amountMinor: '500' }] })).rejects.toThrow(/Insufficient stock/);
    expect(await f.admin('SELECT count(*)::int n FROM finance_operations')).toEqual([{ n: 1 }]);
    expect(await f.admin('SELECT next_number::TEXT n FROM finance_settings')).toEqual([{ n: '2' }]);
  });

  it('cancels an unposted operation permanently and discovers a committed receipt instead of discarding it', async () => {
    const item = await service(); await f.activate(); const key = crypto.randomUUID();
    expect(await f.rpc('finance_cancel_operation', [FINANCE_SHOP, key, 'Owner abandoned draft'])).toEqual({ status: 'CANCELLED' });
    const payload = { lines: [{ itemId: item.id, quantity: '1', rateMinor: '1000' }], payments: [{ accountId: await f.account('1000'), amountMinor: '1000' }] };
    await expect(f.trade('SALE', payload, key)).rejects.toThrow(/different intent/);
    const receipt = await f.trade('SALE', payload);
    expect(await f.rpc('finance_cancel_operation', [FINANCE_SHOP, receipt.operationId, 'Lost response'])).toEqual({ status: 'POSTED', receipt });
    await f.identity(CASHIER);
    await expect(f.rpc('finance_cancel_operation', [FINANCE_SHOP, receipt.operationId, 'Not mine'])).rejects.toThrow(/different user/);
  });

  it('collects outstanding credit and applies advances without recording sales twice', async () => {
    const buyer = await customer(), item = await service(); await f.activate();
    const invoice = await f.trade('SALE', { partyId: buyer.id, lines: [{ itemId: item.id, quantity: '1', rateMinor: '1000' }] });
    await f.payment('RECEIPT', { partyId: buyer.id, amountMinor: '1500', payments: [{ accountId: await f.account('1000'), amountMinor: '1500' }], allocations: [{ invoiceId: invoice.id, amountMinor: '1000' }] });
    await f.trade('SALE', { partyId: buyer.id, lines: [{ itemId: item.id, quantity: '1', rateMinor: '500' }], applyAdvanceMinor: '500' });
    const chart = await balances();
    expect(chart.find(row => row.code === '4010').balance).toBe('-1500');
    expect(chart.find(row => row.code === '1100').balance).toBe('0');
    expect(chart.find(row => row.code === '2100').balance).toBe('0');
  });

  it('separates ticket provider money from commission revenue', async () => {
    const vendor = await supplier(); await f.activate();
    await f.trade('AGENCY', { providerId: vendor.id, providerMinor: '500000', feeMinor: '10000', payments: [{ accountId: await f.account('1000'), amountMinor: '510000' }] });
    const chart = await balances();
    expect(chart.find(row => row.code === '4020').balance).toBe('-10000');
    expect(chart.find(row => row.code === '2000').balance).toBe('-500000');
    expect(chart.find(row => row.code === '4000').balance).toBe('0');
  });

  it('denies cross-shop, cashier setup, revoked sessions, enrolled MFA bypass and raw table access', async () => {
    await f.identity(OUTSIDER); await expect(f.activate()).rejects.toThrow(/membership/);
    await f.identity(CASHIER); await expect(f.activate()).rejects.toThrow(/permission/);
    await f.identity(OWNER, 'aal1'); await expect(f.activate()).rejects.toThrow(/MFA/);
    await f.identity(OWNER, 'aal1', { mfa_required: true }); await expect(f.trade('SALE', {})).rejects.toThrow(/verified/);
    await f.identity(); await expect(f.db.query('SELECT * FROM finance_items')).rejects.toThrow(/permission denied/);
    await f.admin('DELETE FROM auth.sessions WHERE user_id=$1', [OWNER]);
    await expect(f.activate()).rejects.toThrow(/expired or revoked/);
  });

  it('keeps a last active owner and rejects staff membership administration', async () => {
    await expect(f.admin('UPDATE organization_members SET role=$1 WHERE user_id=$2', ['CASHIER', OWNER])).rejects.toThrow(/at least one active owner/);
    await expect(f.admin('DELETE FROM organization_members WHERE user_id=$1', [OWNER])).rejects.toThrow(/at least one active owner/);
    await expect(f.admin('UPDATE organization_members SET is_active=NULL WHERE user_id=$1', [OWNER])).rejects.toThrow(/at least one active owner/);
    expect(await f.admin('SELECT role FROM organization_members WHERE user_id=$1', [OWNER])).toEqual([{ role: 'OWNER' }]);
  });

  it('rejects imbalance, non-exact inputs and anonymous credit without leaving partial documents', async () => {
    await expect(f.control('OPENING', { businessDate: '2026-12-01', verified: true, legacyReviewed: true, journal: [{ accountId: await f.account('1000'), amountMinor: '1' }] })).rejects.toThrow(/balance/);
    const item = await service(); await f.activate();
    await expect(f.trade('SALE', { lines: [{ itemId: item.id, quantity: '1', rateMinor: '1e3' }] })).rejects.toThrow(/exact integer/);
    await expect(f.trade('SALE', { lines: [{ itemId: item.id, quantity: '1', rateMinor: '1000' }] })).rejects.toThrow(/named/);
  });
});

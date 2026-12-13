// @vitest-environment node
import { beforeEach, afterEach, expect, it } from 'vitest';
import { partyDatabase, CASH, SHOP, itemData } from './fixtures/partyDatabase';
import { documentLineTotal } from '../src/lib/documentLines';
let f: Awaited<ReturnType<typeof partyDatabase>>;
beforeEach(async () => { f = await partyDatabase(); }); afterEach(async () => { await f?.close(); });
async function setup(kind = 'CUSTOMER') {
  const item = await f.rpc('inventory_write', [SHOP, crypto.randomUUID(), 'CREATE', JSON.stringify(itemData)]);
  const party = await f.write('CREATE', { kind, name: kind }); return { item, party };
}
const payload = (partyId: string, itemId: string) => ({ partyId, date: '2026-12-01', amountMinor: '2000', paidMinor: '500', accountId: CASH,
  reference: 'STOCK-1', lines: [{ itemId, description: 'Paper', quantity: '10', unitPriceMinor: '200' }] });
const quantity = async () => (await f.rpc('inventory_read', [SHOP, '{}'])).rows[0].quantity;
it('posts sale stock, customer debt and cash atomically and replays once', async () => {
  const { item, party } = await setup(), data = payload(party.id, item.id), op = crypto.randomUUID();
  await f.stockWrite(data, op); await f.stockWrite(data, op);
  expect(await quantity()).toBe('90.000');
  const s = await f.read({ partyId: party.id }); expect(s.summary.dueMinor).toBe('1500'); expect(s.documents[0].lines[0].name).toBe(itemData.name);
  expect((await f.admin('SELECT balance_paisa::text n FROM payment_accounts WHERE id=$1', [CASH]))[0].n).toBe('100500');
  await f.write('UNALLOCATE', { partyId: party.id, id: s.documents[0].id, reason: 'Cancel sale' });
  await f.write('VOID_DOCUMENT', { partyId: party.id, id: s.documents[0].id, reason: 'Cancel sale' }); expect(await quantity()).toBe('100.000');
});
it('increases purchased stock and supplier dues, and reverses a cancelled purchase', async () => {
  const { item, party } = await setup('SUPPLIER'); await f.stockWrite(payload(party.id, item.id)); expect(await quantity()).toBe('110.000');
  const s = await f.read({ partyId: party.id }); expect(s.summary.dueMinor).toBe('1500');
  await f.write('UNALLOCATE', { partyId: party.id, id: s.documents[0].id, reason: 'Wrong purchase' });
  await f.write('VOID_DOCUMENT', { partyId: party.id, id: s.documents[0].id, reason: 'Wrong purchase' }); expect(await quantity()).toBe('100.000');
});
it('rolls back the entire sale on insufficient stock, mismatched totals or invalid payment account', async () => {
  const { item, party } = await setup(), data = payload(party.id, item.id);
  await expect(f.stockWrite({ ...data, amountMinor: '20200', lines: [{ ...data.lines[0], quantity: '101' }] })).rejects.toThrow(/Not enough stock/);
  await expect(f.stockWrite({ ...data, amountMinor: '1999' })).rejects.toThrow(/does not match/);
  await expect(f.stockWrite({ ...data, accountId: '66666666-6666-6666-6666-666666666666' })).rejects.toThrow();
  expect(await quantity()).toBe('100.000'); expect((await f.read({ partyId: party.id })).documents).toHaveLength(0);
});
it('supports service lines and exact per-line rounding without consuming stock', async () => {
  const { item, party } = await setup(); const lines = [{ itemId: item.id, description: 'Paper', quantity: '0.005', unitPriceMinor: '100' },
    { itemId: null, description: 'Typing', quantity: '1', unitPriceMinor: '2500' }];
  expect(documentLineTotal(lines)).toBe('2501');
  await f.stockWrite({ ...payload(party.id, item.id), lines, amountMinor: '2501', paidMinor: '0' });
  expect(await quantity()).toBe('99.995'); expect((await f.read({ partyId: party.id })).summary.dueMinor).toBe('2501');
});

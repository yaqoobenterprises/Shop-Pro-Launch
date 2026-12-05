// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CASHIER, DAY, financeDatabase } from './fixtures/financeDatabase';
describe('authorized financial AI snapshots and durable allowance', () => {
  let f: Awaited<ReturnType<typeof financeDatabase>>;
  beforeEach(async () => { f = await financeDatabase(); await f.activate(); });
  afterEach(async () => { await f?.close(); });
  it('derives exact figures from scoped journals while excluding customer names and free-text documents', async () => {
    const buyer = await f.record('PARTY', { name: 'Confidential customer identity', customer: true });
    const item = await f.record('ITEM', { name: 'Typing', kind: 'SERVICE' });
    await f.trade('SALE', { partyId: buyer.id, description: 'Private agreement text', lines: [{ itemId: item.id, quantity: '1', rateMinor: '9007199254740993' }] });
    const context = await f.rpc('finance_ai_context', [JSON.stringify([{ from: DAY, to: DAY }])]);
    expect(context.source).toBe('SERVER_DATABASE'); expect(context.periods[0].totals.profitMinor).toBe('9007199254740993');
    expect(JSON.stringify(context)).not.toContain('Confidential'); expect(JSON.stringify(context)).not.toContain('Private agreement');
    await f.identity(CASHIER); await expect(f.rpc('finance_ai_context', ['[]'])).rejects.toThrow(/permission/);
  });
  it('enforces a durable shared request limit and rolls back an excess reservation', async () => {
    for (let i = 0; i < 8; i++) await f.rpc('finance_ai_reserve', [1000]);
    await expect(f.rpc('finance_ai_reserve', [1000])).rejects.toThrow(/allowance reached/);
    expect(await f.admin('SELECT requests,reserved_units::TEXT units FROM finance_ai_daily')).toEqual([{ requests: 8, units: '8000' }]);
    await f.identity(CASHIER); await expect(f.rpc('finance_ai_reserve', [1])).rejects.toThrow(/permission/);
  });
});

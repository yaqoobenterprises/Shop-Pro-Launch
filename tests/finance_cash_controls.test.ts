// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DAY, FINANCE_SHOP, financeDatabase } from './fixtures/financeDatabase';

describe('cash availability across posting dates and reversals', () => {
  let f: Awaited<ReturnType<typeof financeDatabase>>;
  beforeEach(async () => { f = await financeDatabase(); await f.activate(); });
  afterEach(async () => { await f?.close(); });

  it('rolls back excess withdrawals and backdated spending that needs future cash', async () => {
    const cash = await f.account('1000');
    await expect(f.control('EXPENSE', { amountMinor: '100001', reason: 'Expense', payments: [{ accountId: cash, amountMinor: '100001' }] })).rejects.toThrow(/funds are insufficient/);
    await f.control('CAPITAL', { amountMinor: '100000', payments: [{ accountId: cash, amountMinor: '100000' }] });
    await expect(f.control('EXPENSE', { businessDate: '2026-12-02', amountMinor: '150000', reason: 'Earlier expense', payments: [{ accountId: cash, amountMinor: '150000' }] })).rejects.toThrow(/earlier receipts/);
    expect((await f.admin("SELECT count(*)::INT n FROM finance_documents WHERE kind='EXPENSE'"))[0].n).toBe(0);
  });

  it('blocks reversing cash already spent and preserves the original receipt', async () => {
    const cash = await f.account('1000');
    const capital = await f.control('CAPITAL', { amountMinor: '100000', payments: [{ accountId: cash, amountMinor: '100000' }] });
    await f.control('EXPENSE', { amountMinor: '150000', reason: 'Verified expense', payments: [{ accountId: cash, amountMinor: '150000' }] });
    await expect(f.rpc('finance_reverse', [FINANCE_SHOP, crypto.randomUUID(), JSON.stringify({ businessDate: DAY, referenceId: capital.id, reason: 'Wrong capital' })])).rejects.toThrow(/funds are insufficient/);
    expect((await f.admin("SELECT count(*)::INT n FROM finance_documents WHERE kind='REVERSAL'"))[0].n).toBe(0);
  });

  it('records negative bank statement balances and rejects counts based on a stale statement', async () => {
    const bank = await f.account('1010');
    await f.control('EXPENSE', { amountMinor: '1000', reason: 'Bank fee', payments: [{ accountId: bank, amountMinor: '1000' }] });
    await f.control('CASH_COUNT', { counts: [{ accountId: bank, countedMinor: '-1000', expectedMinor: '-1000' }] });
    const statement = await f.rpc('finance_statement', [FINANCE_SHOP, 'ACCOUNT', bank, DAY, DAY]);
    await f.control('CAPITAL', { amountMinor: '100', payments: [{ accountId: bank, amountMinor: '100' }] });
    await f.control('EXPENSE', { amountMinor: '100', reason: 'Another bank fee', payments: [{ accountId: bank, amountMinor: '100' }] });
    await expect(f.control('CASH_COUNT', { counts: [{ accountId: bank, countedMinor: '-1000', expectedMinor: '-1000', expectedSequence: statement.lastSequence }] })).rejects.toThrow(/entries changed/);
    await expect(f.control('CASH_COUNT', { counts: [{ accountId: bank, countedMinor: '-1000', expectedMinor: '0' }] })).rejects.toThrow(/changed since the statement/);
    await expect(f.control('CASH_COUNT', { counts: [{ accountId: await f.account('1000'), countedMinor: '-1' }] })).rejects.toThrow(/integer minor units/);
  });
});

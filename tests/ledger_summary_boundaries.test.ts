import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getSecurityPrincipal, setSecurityPrincipal } from '../src/lib/security';
import type { QueuedTransaction } from '../src/services/offlineQueue';
const mocks = vi.hoisted(() => ({ session: vi.fn(), read: vi.fn(), queue: vi.fn(), demo: false }));
vi.mock('../src/lib/supabase', () => ({
  hasConfiguredCloudSession: mocks.session,
  getSupabaseClient: () => ({ from: () => {
    const query = { select: () => query, eq: () => query, order: mocks.read };
    return query;
  } }),
}));
vi.mock('../src/services/offlineQueue', () => ({ getOfflineQueue: mocks.queue }));
vi.mock('../src/services/cashbookRpc', () => ({ cashbookRpc: async () => {
  const response = await mocks.read();
  return { ...response, data: response.data === null ? null : { organizationId:'org-yaqoob-001', rows:response.data } };
} }));
vi.mock('../src/services/ledgerReadPolicy', () => ({ isDemoOrganization: () => mocks.demo, requireAuthoritativeCloudRead: vi.fn() }));
import { getMonthlyLedgerSummary, getYearlyLedgerSummary } from '../src/services/ledgerSummaryService';

const cloudMonth = {
  year: 2026, month: 12, month_start: '2026-12-01', income_paisa: 1234, expense_paisa: 234,
  net_profit_paisa: 1000, capital_in_paisa: 0, withdrawal_paisa: 0, adjustment_in_paisa: 0, adjustment_out_paisa: 0,
};
const queued = (amount: number, type = 'income', extra: Partial<QueuedTransaction> = {}): QueuedTransaction => ({
  id: crypto.randomUUID(), idempotencyKey: crypto.randomUUID(), type, amountPaisa: amount,
  organizationId: 'org-yaqoob-001', createdBy: 'test-owner', businessDate: '2026-12-15', categoryId: null,
  deviceEntryTime: '', rawText: '', createdByName: 'Owner', status: 'queued', attempts: 0, createdAt: 0, ...extra,
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.demo = false;
  mocks.session.mockResolvedValue(true);
  mocks.read.mockResolvedValue({ data: [cloudMonth], error: null });
  mocks.queue.mockResolvedValue([]);
});

describe('legacy summary financial boundary', () => {
  it('preserves exact minor units and keeps capital and drawings separate', async () => {
    expect(await getMonthlyLedgerSummary(2026, 12)).toEqual(cloudMonth);
    mocks.demo = true;
    mocks.queue.mockResolvedValue([queued(1234), queued(234, 'expense'), queued(5000, 'capital_in'), queued(200, 'withdrawal')]);
    const expected = { ...cloudMonth, capital_in_paisa: 5000, withdrawal_paisa: 200 };
    expect(await getMonthlyLedgerSummary(2026, 12)).toEqual(expected);
    expect(await getYearlyLedgerSummary(2026)).toEqual([expected]);
  });
  it.each([NaN, Infinity, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, '1234', null])('rejects invalid cloud amounts without substituting device work: %s', async amount => {
    mocks.read.mockResolvedValue({ data: [{ ...cloudMonth, income_paisa: amount }], error: null });
    mocks.queue.mockResolvedValue([queued(100)]);
    await expect(getMonthlyLedgerSummary(2026, 12)).rejects.toThrow();
    await expect(getYearlyLedgerSummary(2026)).rejects.toThrow();
    expect(mocks.queue).not.toHaveBeenCalled();
  });
  it('rejects inconsistent operating results, wrong periods and duplicate months', async () => {
    for (const row of [{ ...cloudMonth, net_profit_paisa: 999 }, { ...cloudMonth, month: 11 }, { ...cloudMonth, month_start: '2026-11-01' }]) {
      mocks.read.mockResolvedValue({ data: [row], error: null });
      await expect(getMonthlyLedgerSummary(2026, 12)).rejects.toThrow(/verified/);
    }
    mocks.read.mockResolvedValue({ data: [cloudMonth, cloudMonth], error: null });
    await expect(getYearlyLedgerSummary(2026)).rejects.toThrow(/Duplicate/);
  });
  it.each([[queued(Number.MAX_SAFE_INTEGER), queued(1)], [queued(1.5)], [queued(0)], [queued(50, 'adjustment')], [queued(50, 'unknown')]])('rejects invalid or overflowing local totals', async (...rows) => {
    mocks.demo = true;
    mocks.queue.mockResolvedValue(rows);
    await expect(getMonthlyLedgerSummary(2026, 12)).rejects.toThrow();
    await expect(getYearlyLedgerSummary(2026)).rejects.toThrow();
  });
  it('retains the scoped monthly fallback for a failed cloud read', async () => {
    mocks.read.mockResolvedValue({ data: null, error: new Error('offline') });
    mocks.queue.mockResolvedValue([queued(1234), queued(234, 'expense'), queued(999, 'income', { organizationId: 'other-shop' })]);
    expect(await getMonthlyLedgerSummary(2026, 12)).toEqual(cloudMonth);
    await expect(getMonthlyLedgerSummary(2026, 12, { requireCloudSource: true })).rejects.toThrow(/cloud/);
  });
});

describe('legacy summary identity boundary', () => {
  it('rejects a late cloud response before reading any device fallback', async () => {
    mocks.read.mockImplementation(async () => { setSecurityPrincipal(null); return { data: [cloudMonth], error: null }; });
    await expect(getMonthlyLedgerSummary(2026, 12)).rejects.toThrow(/workspace changed/);
    expect(mocks.queue).not.toHaveBeenCalled();
  });
  it('rejects a changed identity even when the session lookup returns false', async () => {
    mocks.session.mockImplementation(async () => { setSecurityPrincipal(null); return false; });
    await expect(getYearlyLedgerSummary(2026)).rejects.toThrow(/workspace changed/);
    expect(mocks.read).not.toHaveBeenCalled();
  });
  it('rejects late device results across a workspace switch', async () => {
    mocks.demo = true;
    mocks.queue.mockImplementation(async () => {
      setSecurityPrincipal({ ...getSecurityPrincipal()!, organizationId: 'other-shop' });
      return [queued(100)];
    });
    await expect(getYearlyLedgerSummary(2026)).rejects.toThrow(/workspace changed/);
  });
});

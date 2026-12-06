import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as cloud from '../src/lib/supabase';
import { setSecurityPrincipal } from '../src/lib/security';
import { ledgerService } from '../src/services/ledgerService';
import { cacheAccounts, getOfflineAccountOperations, removeOfflineAccountOperation } from '../src/services/offlineAccountStore';
import { dequeueOfflineTransaction, enqueueOfflineTransaction, getOfflineQueue, type QueuedTransaction } from '../src/services/offlineQueue';
import type { Transaction } from '../src/types/ledger';
import { buildReportCategoryBreakdown, buildReportTrend, calculateReportTotals } from '../src/lib/reportAnalytics';

const org = 'audit-shop', actor = 'audit-owner', date = '2026-12-06';
const category = '11111111-1111-1111-1111-111111111111';
const pending = (key: string): QueuedTransaction => ({
  id: key, idempotencyKey: key, organizationId: org, createdBy: actor, accountId: 'cash',
  type: 'income', amountPaisa: 10000, categoryId: category, businessDate: date,
  deviceEntryTime: `${date}T10:00:00Z`, note: null, rawText: 'PRINT 100', createdByName: 'Owner',
  status: 'queued', attempts: 1, createdAt: Date.now(),
});
function query(result: { data: unknown; error: unknown }) {
  return { select: vi.fn().mockReturnThis(), insert: vi.fn().mockReturnThis(), upsert: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(), order: vi.fn().mockResolvedValue(result),
    maybeSingle: vi.fn().mockResolvedValue(result), single: vi.fn().mockResolvedValue(result) };
}
beforeEach(() => {
  setSecurityPrincipal({ id: actor, organizationId: org, fullName: 'Owner', role: 'OWNER' });
  vi.spyOn(cloud, 'hasConfiguredCloudSession').mockResolvedValue(true);
  vi.spyOn(cloud, 'isSupabaseConfigured').mockReturnValue(true);
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
});
afterEach(async () => {
  for (const row of await getOfflineQueue()) if (row.organizationId === org) await dequeueOfflineTransaction(row.idempotencyKey);
  for (const operation of await getOfflineAccountOperations(org)) await removeOfflineAccountOperation(operation.id);
  vi.restoreAllMocks();
});

describe('posted cashbook and uncertain local acknowledgements', () => {
  it('does not read queued monthly totals after sign-out', async () => {
    await enqueueOfflineTransaction(pending('signed-out'));
    setSecurityPrincipal(null);
    expect(await ledgerService.getMonthlySummary(2026, 12)).toBeNull();
  });

  it('keeps daily cloud totals authoritative while both posted and unposted receipts remain queued', async () => {
    await enqueueOfflineTransaction(pending('committed'));
    await enqueueOfflineTransaction(pending('unposted'));
    const summary = { business_date: date, income_paisa: 10000, expense_paisa: 0, net_profit_paisa: 10000,
      capital_in_paisa: 0, withdrawal_paisa: 0, adjustment_in_paisa: 0, adjustment_out_paisa: 0, transaction_count: 1 };
    vi.spyOn(cloud, 'getSupabaseClient').mockReturnValue({ from: vi.fn(() => query({ data: summary, error: null })) } as never);
    expect(await ledgerService.getDailySummary(date)).toEqual(summary);
    expect(await getOfflineQueue()).toHaveLength(2);
  });

  it('deduplicates a committed feed receipt by posting key even when its server ID differs', async () => {
    await enqueueOfflineTransaction(pending('committed'));
    vi.spyOn(ledgerService, 'getPaymentAccounts').mockResolvedValue([]);
    const receipt = { id: 'server-id', idempotency_key: 'committed', business_date: date,
      device_entry_time: `${date}T10:00:00Z`, status: 'voided' };
    vi.spyOn(ledgerService, 'getAllFilteredTransactions').mockResolvedValue([receipt] as Transaction[]);
    const rows = await ledgerService.getTransactionsForDate(date);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject(receipt);
  });

  it('requires the complete cloud register for a daily feed and surfaces a failed read', async () => {
    vi.spyOn(ledgerService, 'getPaymentAccounts').mockResolvedValue([]);
    const read = vi.spyOn(ledgerService, 'getAllFilteredTransactions').mockRejectedValue(new Error('Cloud history unavailable'));
    await expect(ledgerService.getTransactionsForDate(date)).rejects.toThrow('Cloud history unavailable');
    expect(read).toHaveBeenCalledWith({ startDate: date, endDate: date, status: 'all' },
      { requireCloudSource: true, supportingAccounts: [] });
  });

  it.each([
    { adjustment_dir: 'out' }, { business_date: '2026-12-05' }, { note: 'Different reason' },
  ])('rejects a retry key whose saved financial details differ: %j', async (changed) => {
    const receipt = { id: 'receipt', organization_id: org, created_by: actor, account_id: 'cash',
      type: 'adjustment', amount_paisa: 10000, category_id: null, raw_text: 'Cash correction',
      adjustment_dir: 'in', business_date: date, note: 'Counted cash', status: 'active', idempotency_key: 'same-key', ...changed };
    const insert = query({ data: null, error: null }), read = query({ data: receipt, error: null });
    vi.spyOn(cloud, 'getSupabaseClient').mockReturnValue({ from: vi.fn(() => ({
      upsert: vi.fn().mockReturnValue(insert), select: vi.fn().mockReturnValue(read),
    })) } as never);
    await expect(ledgerService.recordTransaction({ type: 'adjustment', amountPaisa: 10000, categoryId: null,
      accountId: 'cash', adjustmentDir: 'in', businessDate: date, note: 'Counted cash', rawText: 'Cash correction',
      createdByName: 'Owner', idempotencyKey: 'same-key' }, actor)).rejects.toThrow(/different entry/);
  });

  it.each([
    { code: 'P0001', offline: false }, { code: '42501', offline: false },
    { code: '22P02', offline: false }, { code: 'PGRST202', offline: false }, { code: 'P0001', offline: true },
  ])('surfaces a definitive server rejection without saving an offline entry: %j', async ({ code, offline }) => {
    Object.defineProperty(navigator, 'onLine', { value: !offline, configurable: true });
    await cacheAccounts([{ id: 'cash', organization_id: org, name: 'Cash', type: 'CASH', balance_paisa: 0,
      current_balance: 0, opening_balance: 0, is_active: true, is_default: true, created_at: `${date}T00:00:00Z` }]);
    const error = { code, message: 'Entry was rejected by the server' };
    vi.spyOn(cloud, 'getSupabaseClient').mockReturnValue({ from: vi.fn(() => query({ data: null, error })) } as never);
    await expect(ledgerService.recordTransaction({ type: 'income', amountPaisa: 10000, categoryId: category,
      accountId: 'cash', businessDate: date, rawText: 'PRINT 100', createdByName: 'Owner' }, actor)).rejects.toEqual(error);
    expect(await getOfflineQueue()).toHaveLength(0);
  });

  it.each(['create', 'update', 'transfer'])('does not queue a rejected account %s', async kind => {
    await cacheAccounts(['cash', 'bank'].map(id => ({ id, organization_id: org, name: id, type: 'CASH' as const,
      balance_paisa: 0, current_balance: 0, opening_balance: 0, is_active: true, is_default: false, created_at: `${date}T00:00:00Z` })));
    const error = { code: 'P0001', message: 'Account operation rejected' };
    const request = { ...query({ data: null, error }), update: vi.fn().mockReturnThis() };
    vi.spyOn(cloud, 'getSupabaseClient').mockReturnValue({ from: vi.fn(() => request) } as never);
    const result = kind === 'create' ? ledgerService.createPaymentAccount({ name: 'New', type: 'BANK', openingBalancePaisa: 0 })
      : kind === 'update' ? ledgerService.updatePaymentAccount('cash', { name: 'Changed' })
        : ledgerService.transferBetweenAccounts({ fromAccountId: 'cash', toAccountId: 'bank', amountPaisa: 100 });
    await expect(result).rejects.toEqual(error);
    expect(await getOfflineAccountOperations(org)).toEqual([]);
  });

  it('keeps an empty posted category result empty when a local expense is pending', async () => {
    await enqueueOfflineTransaction({ ...pending('pending-expense'), type: 'expense' });
    const fallback = vi.spyOn(ledgerService, 'getTransactionsForDate');
    vi.spyOn(cloud, 'getSupabaseClient').mockReturnValue({ from: vi.fn(() => ({
      select: () => ({ eq: vi.fn().mockResolvedValue({ data: [], error: null }) }),
    })) } as never);
    expect(await ledgerService.getCategoryBreakdown(date)).toEqual([]);
    expect(fallback).not.toHaveBeenCalled();
  });

  it('surfaces a failed category read instead of presenting queued-only categories', async () => {
    vi.spyOn(cloud, 'getSupabaseClient').mockReturnValue({ from: vi.fn(() => ({
      select: () => ({ eq: vi.fn().mockResolvedValue({ data: null, error: { message: 'Unavailable' } }) }),
    })) } as never);
    await expect(ledgerService.getCategoryBreakdown(date)).rejects.toThrow(/could not be verified/);
  });

  it('keeps uncategorised income, expense and owner contributions separate offline', async () => {
    vi.mocked(cloud.hasConfiguredCloudSession).mockResolvedValue(false);
    vi.spyOn(ledgerService, 'getTransactionsForDate').mockResolvedValue(['income', 'expense', 'capital_in'].map(type => ({
      type, status: 'active', amount_paisa: 100, category_id: null, business_date: date,
    })) as Transaction[]);
    const categories = await ledgerService.getCategoryBreakdown(date);
    expect(categories.map(row => row.type).sort()).toEqual(['capital_in', 'expense', 'income']);
    expect(categories.every(row => row.total_paisa === 100)).toBe(true);
  });
});

describe('operating report integrity', () => {
  const entry = (amount: number, status: Transaction['status'] = 'active') => ({
    amount_paisa: amount, status, type: 'income', business_date: date, category_id: category,
  }) as Transaction;
  it('excludes voided receipts from totals, trends and category amounts', () => {
    const rows = [entry(10000), entry(20000, 'voided')];
    expect(calculateReportTotals(rows)).toMatchObject({ income_paisa: 10000, transaction_count: 1 });
    expect(buildReportTrend(rows, date, date)[0]).toMatchObject({ income_paisa: 10000, transaction_count: 1 });
    expect(buildReportCategoryBreakdown(rows)[0]).toMatchObject({ total_paisa: 10000, entry_count: 1 });
  });
  it.each([Number.NaN, 1.5, Number.MAX_SAFE_INTEGER + 1])('rejects an invalid stored amount: %s', amount => {
    expect(() => calculateReportTotals([entry(amount)])).toThrow(/precision|integer/);
  });
  it('rejects aggregate overflow instead of silently rounding a report', () => {
    const rows = [entry(Number.MAX_SAFE_INTEGER), entry(2)];
    expect(() => calculateReportTotals(rows)).toThrow(/precision|integer/);
    expect(() => buildReportTrend(rows, date, date)).toThrow(/precision|integer/);
    expect(() => buildReportCategoryBreakdown(rows)).toThrow(/precision|integer/);
  });
});

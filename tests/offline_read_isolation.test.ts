import { afterEach, describe, expect, it, vi } from 'vitest';
import { ledgerService } from '../src/services/ledgerService';
import { setSecurityPrincipal } from '../src/lib/security';
import { dequeueOfflineTransaction, enqueueOfflineTransaction, type QueuedTransaction } from '../src/services/offlineQueue';
import * as supabase from '../src/lib/supabase';

afterEach(async () => {
  await dequeueOfflineTransaction('audit-orphan');
  await dequeueOfflineTransaction('audit-owned');
  vi.restoreAllMocks();
});

describe('local historical read scope', () => {
  it.each([0, -1, 1.25, Number.MAX_SAFE_INTEGER + 1])('rejects invalid minor units before any posting work: %s', async (amountPaisa) => {
    const client = vi.spyOn(supabase, 'getSupabaseClient');
    await expect(ledgerService.recordTransaction({
      type: 'income', amountPaisa, accountId: 'cash', categoryId: null,
      rawText: 'Invalid amount', createdByName: 'Owner',
    }, 'test-owner')).rejects.toThrow(/whole minor units/);
    expect(client).not.toHaveBeenCalled();
  });
  it('keeps unscoped legacy work recoverable without disclosing it as this shop history', async () => {
    vi.spyOn(supabase, 'isSupabaseConfigured').mockReturnValue(false);
    const item = { id: 'orphan', idempotencyKey: 'audit-orphan', amountPaisa: 123, type: 'income', businessDate: '2026-12-02', categoryId: null } as QueuedTransaction;
    await enqueueOfflineTransaction(item);
    await enqueueOfflineTransaction({ ...item, id: 'owned', idempotencyKey: 'audit-owned', organizationId: 'org-yaqoob-001', createdBy: 'test-owner' });
    expect((await ledgerService.getFilteredTransactions()).transactions.map(row => row.id)).toEqual(['owned']);
    setSecurityPrincipal(null);
    expect((await ledgerService.getFilteredTransactions()).transactions).toEqual([]);
    expect(await ledgerService.getMonthlySummary(2026, 12)).toBeNull();
    expect(await ledgerService.getMonthlyReport(2026)).toEqual([]);
  });
});

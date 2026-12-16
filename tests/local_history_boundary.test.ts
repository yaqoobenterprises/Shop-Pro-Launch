import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getSecurityPrincipal, setSecurityPrincipal } from '../src/lib/security';
import { ledgerService } from '../src/services/ledgerService';
import { getOfflineQueue, type QueuedTransaction } from '../src/services/offlineQueue';
import * as supabase from '../src/lib/supabase';

vi.mock('../src/services/offlineQueue', async original => ({
  ...await original<typeof import('../src/services/offlineQueue')>(), getOfflineQueue: vi.fn(),
}));
const make = (id: string, at: string, amountPaisa: number): QueuedTransaction => ({
  id, idempotencyKey: id, organizationId: 'org-yaqoob-001', createdBy: 'test-owner', accountId: 'cash',
  type: 'income', amountPaisa, categoryId: null, businessDate: '2026-12-16', deviceEntryTime: at,
  rawText: id, createdByName: 'Owner', status: 'queued', attempts: 0, createdAt: Date.parse(at),
});
const rows = [make('old', '2026-12-01T00:00:00Z', 100), make('tie-a', '2026-12-16T10:00:00Z', 1234),
  make('tie-z', '2026-12-16T15:00:00+05:00', 101), make('newest', '2026-12-16T10:01:00Z', 50)];
beforeEach(() => {
  vi.mocked(getOfflineQueue).mockResolvedValue(rows);
  vi.spyOn(supabase, 'isSupabaseConfigured').mockReturnValue(false);
  vi.spyOn(ledgerService, 'getPaymentAccounts').mockResolvedValue([]);
});
afterEach(() => vi.restoreAllMocks());

describe('local history pagination and identity', () => {
  it('shows newest entries first with deterministic tied timestamps, preserving every amount across pages', async () => {
    const first = await ledgerService.getFilteredTransactions({ limit: 2 });
    const second = await ledgerService.getFilteredTransactions({ limit: 2, offset: 2 });
    expect(first.transactions.map(row => row.id)).toEqual(['newest', 'tie-z']);
    expect(second.transactions.map(row => row.id)).toEqual(['tie-a', 'old']);
    expect(first.count).toBe(4);
    expect(second.count).toBe(4);
    const complete = [...first.transactions, ...second.transactions];
    expect(new Set(complete.map(row => row.id)).size).toBe(4);
    expect(complete.reduce((sum, row) => sum + row.amount_paisa, 0)).toBe(1485);
    expect(rows.map(row => row.id)).toEqual(['old', 'tie-a', 'tie-z', 'newest']);
  });
  it.each(['accounts', 'queue'] as const)('does not return old-shop data after identity changes during %s read', async stage => {
    const old = getSecurityPrincipal()!;
    const change = () => { setSecurityPrincipal({ ...old, id: 'another-user', organizationId: 'another-shop' }); };
    if (stage === 'accounts') vi.mocked(ledgerService.getPaymentAccounts).mockImplementation(async () => { change(); return []; });
    else vi.mocked(getOfflineQueue).mockImplementation(async () => { change(); return rows; });
    await expect(ledgerService.getFilteredTransactions()).rejects.toThrow(/workspace changed/i);
  });
  it('rejects logout and re-entry into the same identity during a queued read', async () => {
    const old = getSecurityPrincipal()!;
    vi.mocked(getOfflineQueue).mockImplementation(async () => { setSecurityPrincipal(null); setSecurityPrincipal(old); return rows; });
    await expect(ledgerService.getFilteredTransactions()).rejects.toThrow(/workspace changed/i);
  });
});

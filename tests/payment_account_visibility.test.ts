import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as supabase from '../src/lib/supabase';
import { setSecurityPrincipal } from '../src/lib/security';
import { ledgerService } from '../src/services/ledgerService';
import { cacheAccounts, enqueueOfflineAccountOperation, getCachedAccounts, getOfflineAccountOperations, removeOfflineAccountOperation, replaceCachedAccounts } from '../src/services/offlineAccountStore';
import type { LedgerAccount } from '../src/types/ledger';

const shop = 'account-visibility-test-shop';
const accounts = [
  { id: 'visibility-active', organization_id: shop, name: 'Counter cash', type: 'CASH', balance_paisa: 125050, is_active: true, is_default: true },
  { id: 'visibility-inactive', organization_id: shop, name: 'Old reserve', type: 'BANK', balance_paisa: 0, is_active: false, is_default: false },
] as LedgerAccount[];
beforeEach(() => {
  setSecurityPrincipal({ id: 'visibility-owner', organizationId: shop, role: 'OWNER', fullName: 'Sample owner' });
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
});
afterEach(async () => {
  for (const operation of await getOfflineAccountOperations(shop)) await removeOfflineAccountOperation(operation.id);
  await replaceCachedAccounts(shop, []);
  await replaceCachedAccounts('account-visibility-other-shop', []);
  setSecurityPrincipal(null); vi.restoreAllMocks();
});
describe('account management visibility contract', () => {
  it('ignores omitted fields in older status-only pending patches', async () => {
    vi.spyOn(supabase, 'hasConfiguredCloudSession').mockResolvedValue(false);
    await cacheAccounts(accounts);
    await enqueueOfflineAccountOperation({ id: 'legacy-status-patch', kind: 'UPDATE', organizationId: shop,
      createdBy: 'visibility-owner', createdAt: '2026-12-03T08:00:00Z', attempts: 0,
      accountId: accounts[0].id, changes: { is_active: false, name: undefined } });
    const all = await ledgerService.getPaymentAccounts({ includeInactive: true });
    expect(all.find(account => account.id === accounts[0].id)).toMatchObject({ name: 'Counter cash', is_active: false });
  });
  it('recovers a missing cached name from its retained original account creation', async () => {
    vi.spyOn(supabase, 'hasConfiguredCloudSession').mockResolvedValue(false);
    await enqueueOfflineAccountOperation({ id: accounts[0].id, kind: 'CREATE', organizationId: shop,
      createdBy: 'visibility-owner', createdAt: '2026-12-03T08:00:00Z', attempts: 0, account: accounts[0] });
    await cacheAccounts([{ ...accounts[0], name: undefined } as unknown as LedgerAccount]);
    await enqueueOfflineAccountOperation({ id: 'legacy-status-patch', kind: 'UPDATE', organizationId: shop,
      createdBy: 'visibility-owner', createdAt: '2026-12-03T08:01:00Z', attempts: 0,
      accountId: accounts[0].id, changes: { is_active: false, name: undefined } });
    expect((await ledgerService.getPaymentAccounts({ includeInactive: true }))[0]).toMatchObject({ name: 'Counter cash', is_active: false });
  });
  it('keeps inactive cached accounts manageable while default pickers stay active-only', async () => {
    vi.spyOn(supabase, 'hasConfiguredCloudSession').mockResolvedValue(false);
    await cacheAccounts([...accounts, { ...accounts[0], id: 'other-account', organization_id: 'account-visibility-other-shop' }]);
    expect((await ledgerService.getPaymentAccounts()).map(account => account.id)).toEqual(['visibility-active']);
    expect((await ledgerService.getPaymentAccounts({ includeInactive: true })).map(account => account.id)).toEqual(['visibility-active', 'visibility-inactive']);
    expect(await ledgerService.updatePaymentAccount('visibility-inactive', { is_active: true })).toBe(true);
    expect((await ledgerService.getPaymentAccounts()).map(account => account.id)).toContain('visibility-inactive');
    expect((await ledgerService.getPaymentAccounts()).find(account => account.id === 'visibility-inactive')?.name).toBe('Old reserve');
    await ledgerService.updatePaymentAccount('visibility-inactive', { is_active: false });
    expect((await ledgerService.getPaymentAccounts()).map(account => account.id)).not.toContain('visibility-inactive');
    expect((await ledgerService.getPaymentAccounts({ includeInactive: true })).find(account => account.id === 'visibility-inactive')?.is_active).toBe(false);
    expect((await ledgerService.getPaymentAccounts({ includeInactive: true })).find(account => account.id === 'visibility-inactive')?.name).toBe('Old reserve');
  });
  it('preserves successive account edits with identical timestamps and reversed UUID order', async () => {
    vi.spyOn(supabase, 'hasConfiguredCloudSession').mockResolvedValue(false);
    await cacheAccounts(accounts);
    const common = { kind: 'UPDATE' as const, organizationId: shop, createdBy: 'visibility-owner',
      createdAt: '2026-12-14T12:00:00.000Z', attempts: 0, accountId: accounts[1].id };
    await enqueueOfflineAccountOperation({ ...common, id: 'z-first-update', changes: { is_active: true } });
    await enqueueOfflineAccountOperation({ ...common, id: 'a-second-update', changes: { is_active: false } });
    const pending = await getOfflineAccountOperations(shop);
    expect(pending.map(operation => operation.id)).toEqual(['z-first-update', 'a-second-update']);
    expect(pending[1].createdAt > pending[0].createdAt).toBe(true);
    expect((await ledgerService.getPaymentAccounts()).map(account => account.id)).not.toContain(accounts[1].id);
    expect((await ledgerService.getPaymentAccounts({ includeInactive: true })).find(account => account.id === accounts[1].id)?.name).toBe('Old reserve');
  });
  it('shares a scoped cloud snapshot without losing inactive cached records on active-only reads', async () => {
    vi.spyOn(supabase, 'hasConfiguredCloudSession').mockResolvedValue(true);
    const query = {
      select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
      then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: accounts, error: null }).then(resolve),
    };
    const from = vi.fn(() => query);
    vi.spyOn(supabase, 'getSupabaseClient').mockReturnValue({ from } as never);
    const [active, all] = await Promise.all([ledgerService.getPaymentAccounts(), ledgerService.getPaymentAccounts({ includeInactive: true })]);
    expect(active).toHaveLength(1); expect(all).toHaveLength(2);
    expect(from).toHaveBeenCalledOnce();
    expect(query.eq).toHaveBeenCalledWith('organization_id', shop);
    await ledgerService.getPaymentAccounts();
    expect((await getCachedAccounts(shop)).map(account => account.id)).toContain('visibility-inactive');
    expect(all[0].balance_paisa).toBe(125050);
  });
  it('does not treat inactive cached accounts as an authoritative cloud read', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    await cacheAccounts(accounts);
    await expect(ledgerService.getPaymentAccounts({ includeInactive: true, requireCloudSource: true })).rejects.toThrow(/reconnect/i);
  });
});

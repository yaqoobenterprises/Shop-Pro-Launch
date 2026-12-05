import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { financeService } from '../src/services/financeService';
import { ledgerService } from '../src/services/ledgerService';
import { setSecurityPrincipal } from '../src/lib/security';

describe('authoritative legacy snapshot reads', () => {
  const snapshot = () => ({ source: 'CLOUD', scope: 'SHOP_LEGACY', asOf: '2026-12-05T12:00:00Z', complete: true, totalCount: '1', rows: [{ id: 'old-1', organization_id: 'shop', amount_paisa: '9007199254740991' }] });
  beforeEach(() => setSecurityPrincipal({ id: 'owner', organizationId: 'shop', role: 'OWNER', fullName: 'Owner' }));
  afterEach(() => { vi.restoreAllMocks(); setSecurityPrincipal(null); });

  it('loads one stable snapshot with exact checked amounts and excludes local work', async () => {
    const read = vi.spyOn(financeService, 'legacySnapshot').mockResolvedValue(snapshot());
    const page = vi.spyOn(ledgerService, 'getFilteredTransactions');
    const rows = await ledgerService.getAllFilteredTransactions({ status: 'all' });
    expect(rows[0].amount_paisa).toBe(Number.MAX_SAFE_INTEGER);
    expect(read).toHaveBeenCalledWith('shop', { status: 'all' }); expect(page).not.toHaveBeenCalled();
    expect(rows.snapshot).toMatchObject({ source: 'CLOUD', complete: true, pendingIncluded: false });
  });

  it('rejects incomplete, cross-shop, duplicated or unsafe values instead of paging or falling back', async () => {
    const read = vi.spyOn(financeService, 'legacySnapshot');
    for (const invalid of [
      { ...snapshot(), complete: false }, { ...snapshot(), totalCount: '2' },
      { ...snapshot(), rows: [{ ...snapshot().rows[0], organization_id: 'other' }] },
      { ...snapshot(), rows: [{ ...snapshot().rows[0], amount_paisa: '9007199254740992' }] },
      { ...snapshot(), totalCount: '2', rows: [snapshot().rows[0], snapshot().rows[0]] },
    ]) {
      read.mockResolvedValueOnce(invalid);
      await expect(ledgerService.getAllFilteredTransactions()).rejects.toThrow(/verified|unsupported|inconsistent/);
    }
    read.mockRejectedValue(new Error('Cloud unavailable'));
    await expect(ledgerService.getAllFilteredTransactions()).rejects.toThrow('Cloud unavailable');
  });

  it('withholds the old user’s result after an account switch', async () => {
    vi.spyOn(financeService, 'legacySnapshot').mockImplementation(async () => {
      setSecurityPrincipal({ id: 'cashier', organizationId: 'shop', role: 'CASHIER', fullName: 'Cashier' }); return snapshot();
    });
    await expect(ledgerService.getAllFilteredTransactions()).rejects.toThrow(/Sign-in changed/);
  });
});

import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { financeDraftService } from '../src/services/financeDraftService';
import { financeService, FinanceRequestError } from '../src/services/financeService';
import { setSecurityPrincipal } from '../src/lib/security';
import type { FinanceReceipt } from '../src/types/finance';

describe('durable drafts and unknown posting outcomes', () => {
  let org: string;
  const payload = { businessDate: '2026-12-05', lines: [{ itemId: 'typing', quantity: '2', rateMinor: '500' }] };
  const signIn = (id = 'owner') => setSecurityPrincipal({ id, organizationId: org, role: 'OWNER', fullName: 'Owner' });
  const receipt = (id: string): FinanceReceipt => ({ id: crypto.randomUUID(), operationId: id, organizationId: org, number: 'YE-2026-000001', kind: 'SALE', businessDate: '2026-12-05', totalMinor: '1000', postedAt: new Date().toISOString() });
  beforeEach(() => { org = crypto.randomUUID(); signIn(); });
  afterEach(() => { vi.restoreAllMocks(); setSecurityPrincipal(null); });

  it('keeps the exact operation after a lost response, across logout, and confirms its original receipt', async () => {
    const draft = await financeDraftService.save(org, 'trade', 'SALE', payload);
    const post = vi.spyOn(financeService, 'post').mockRejectedValueOnce(new Error('Network response lost'));
    await expect(financeDraftService.submit(org, draft.id)).rejects.toThrow(/lost/);
    setSecurityPrincipal(null); await expect(financeDraftService.list(org)).rejects.toThrow(/Authentication/);
    signIn('staff'); expect(await financeDraftService.list(org)).toEqual([]);
    signIn(); const restored = (await financeDraftService.list(org))[0];
    expect(restored.state).toBe('UNCERTAIN'); expect(restored.payload).toEqual(payload);
    await expect(financeDraftService.save(org, 'trade', 'SALE', { ...payload, note: 'Changed' }, draft.id, restored.revision)).rejects.toThrow(/changed or was submitted/);
    post.mockRejectedValueOnce(new FinanceRequestError('Membership temporarily removed', true));
    await expect(financeDraftService.submit(org, draft.id)).rejects.toThrow(/Membership/);
    expect((await financeDraftService.list(org))[0].state).toBe('UNCERTAIN');
    const originalReceipt = receipt(draft.id); post.mockResolvedValueOnce(originalReceipt);
    expect(await financeDraftService.submit(org, draft.id)).toEqual(originalReceipt);
    expect(post.mock.calls.map(call => call[1])).toEqual([draft.id, draft.id, draft.id]);
    expect(post.mock.calls.map(call => call[4])).toEqual([payload, payload, payload]);
    expect(await financeDraftService.submit(org, draft.id)).toEqual(originalReceipt);
    expect(post).toHaveBeenCalledTimes(3);
  });

  it('allows correction after a confirmed SQL rollback and rejects stale draft edits', async () => {
    const draft = await financeDraftService.save(org, 'trade', 'SALE', payload);
    vi.spyOn(financeService, 'post').mockRejectedValue(new FinanceRequestError('Insufficient stock', true));
    await expect(financeDraftService.submit(org, draft.id)).rejects.toThrow(/Insufficient/);
    const rejected = (await financeDraftService.list(org))[0]; expect(rejected.state).toBe('DRAFT');
    const edited = await financeDraftService.save(org, 'trade', 'SALE', { ...payload, note: 'Reviewed stock' }, draft.id, rejected.revision);
    await expect(financeDraftService.save(org, 'trade', 'SALE', payload, draft.id, rejected.revision)).rejects.toThrow(/changed/);
    expect((await financeDraftService.list(org))[0].revision).toBe(edited.revision);
  });

  it('does not submit anything merely because connectivity returns', async () => {
    await financeDraftService.save(org, 'trade', 'SALE', payload);
    const post = vi.spyOn(financeService, 'post');
    window.dispatchEvent(new Event('online'));
    expect((await financeDraftService.list(org))[0].state).toBe('DRAFT'); expect(post).not.toHaveBeenCalled();
  });
});

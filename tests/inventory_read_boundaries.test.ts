import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getSecurityPrincipal, setSecurityPrincipal } from '../src/lib/security';
const mocks = vi.hoisted(() => ({ session: vi.fn(), rpc: vi.fn(), from: vi.fn() }));
vi.mock('../src/lib/supabase', () => ({
  hasActiveSupabaseSession: mocks.session,
  getSupabaseClient: () => ({ rpc: mocks.rpc, from: mocks.from }),
}));
import { readInventoryPages } from '../src/services/inventoryPagination';
import { loadInventory, saveInventoryParty } from '../src/services/inventoryService';

describe('inventory complete detail pagination', () => {
  it('reads all pages instead of truncating at 100 payments or movements', async () => {
    const rows = Array.from({ length: 1207 }, (_, i) => ({ id: String(i) }));
    const load = vi.fn(async (from, to) => ({ data: rows.slice(from, to + 1), count: rows.length, error: null }));
    expect(await readInventoryPages(load, () => {})).toEqual(rows);
    expect(load.mock.calls).toEqual([[0, 499], [500, 999], [1000, 1499]]);
  });
  it('fails visibly if pagination repeats a row', async () => {
    const load = vi.fn(async () => ({ data: Array.from({ length: 500 }, (_, i) => ({ id: String(i) })), count: 1000, error: null }));
    await expect(readInventoryPages(load, () => {})).rejects.toThrow(/changed/);
  });
  it('rejects a server row cap instead of labelling a partial history complete', async () => {
    await expect(readInventoryPages(async () => ({ data: [{ id: 'only-one' }], count: 1207, error: null }), () => {}))
      .rejects.toThrow(/Complete inventory history/);
  });
  it.each([undefined, null, NaN, -1, 1.5])('requires a valid exact count on every page: %s', async count => {
    await expect(readInventoryPages(async () => ({ data: [], count, error: null }), () => {})).rejects.toThrow(/Complete inventory history/);
  });
  it('rejects changes in count between pages', async () => {
    await expect(readInventoryPages(async from => ({
      data: Array.from({ length: from ? 1 : 500 }, (_, i) => ({ id: String(from + i) })),
      count: from ? 501 : 502, error: null,
    }), () => {})).rejects.toThrow(/changed/);
  });
  it('does not return late data after the identity changes', async () => {
    let allowed = true;
    await expect(readInventoryPages(async () => { allowed = false; return { data: [{ id: 'old-shop' }], error: null }; },
      () => { if (!allowed) throw new Error('Workspace changed'); })).rejects.toThrow(/Workspace changed/);
  });
});

describe('inventory posting identity boundary', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    mocks.session.mockResolvedValue(true);
    mocks.rpc.mockResolvedValue({ data: 'key', error: null });
  });
  it('rejects a capped catalog instead of publishing a partial inventory value', async () => {
    const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
      range: vi.fn().mockReturnThis(), returns: vi.fn().mockResolvedValue({ data: [{ id: 'item', name: 'Item' }], count: 501, error: null }) };
    mocks.from.mockReturnValue(query);
    await expect(loadInventory(getSecurityPrincipal()!.organizationId)).rejects.toThrow(/Complete inventory history/);
    expect(query.select).toHaveBeenCalledWith('id,service_id,item_id,quantity::text', { count: 'exact' });
  });
  it('does not submit if the principal changes during session lookup', async () => {
    const shop = getSecurityPrincipal()!.organizationId;
    mocks.session.mockImplementation(async () => { setSecurityPrincipal(null); return true; });
    await expect(saveInventoryParty(shop, 'key', 'customer', 'Name')).rejects.toThrow(/workspace changed/i);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it('preserves uncertain submission semantics on an identity change after posting', async () => {
    const shop = getSecurityPrincipal()!.organizationId;
    mocks.rpc.mockImplementation(async () => { setSecurityPrincipal(null); return { data: 'key', error: null }; });
    await expect(saveInventoryParty(shop, 'key', 'customer', 'Name')).rejects.toMatchObject({ uncertain: true });
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });
});

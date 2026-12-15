import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getSecurityPrincipal, setSecurityPrincipal } from '../src/lib/security';
const mocks = vi.hoisted(() => ({ session: vi.fn(), rpc: vi.fn(), from: vi.fn() }));
vi.mock('../src/lib/supabase', () => ({
  hasActiveSupabaseSession: mocks.session,
  getSupabaseClient: () => ({ rpc: mocks.rpc, from: mocks.from }),
}));
import { readInventoryPages } from '../src/services/inventoryPagination';
import { saveInventoryParty } from '../src/services/inventoryService';

describe('inventory complete detail pagination', () => {
  it('reads all pages instead of truncating at 100 payments or movements', async () => {
    const rows = Array.from({ length: 1207 }, (_, i) => ({ id: String(i) }));
    const load = vi.fn(async (from, to) => ({ data: rows.slice(from, to + 1), error: null }));
    expect(await readInventoryPages(load, () => {})).toEqual(rows);
    expect(load.mock.calls).toEqual([[0, 499], [500, 999], [1000, 1499]]);
  });
  it('fails visibly if pagination repeats a row', async () => {
    const load = vi.fn(async () => ({ data: Array.from({ length: 500 }, (_, i) => ({ id: String(i) })), error: null }));
    await expect(readInventoryPages(load, () => {})).rejects.toThrow(/changed/);
  });
  it('rejects a server row cap instead of labelling a partial history complete', async () => {
    await expect(readInventoryPages(async () => ({ data: [{ id: 'only-one' }], count: 1207, error: null }), () => {}))
      .rejects.toThrow(/Complete inventory history/);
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

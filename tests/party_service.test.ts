import { beforeEach, expect, it, vi } from 'vitest';
import { partyService, PartyRequestError } from '../src/services/partyService';
const mock = vi.hoisted(() => ({ rpc: vi.fn(), read: vi.fn(), principal: { id: 'owner', organizationId: 'shop', role: 'OWNER', fullName: 'Owner' } }));
vi.mock('../src/lib/supabase', () => ({ getSupabaseClient: () => ({ rpc: mock.rpc }) }));
vi.mock('../src/lib/security', () => ({ requireOrganization: () => ({ ...mock.principal }), getSecurityPrincipal: () => mock.principal }));
vi.mock('../src/services/ledgerReadPolicy', () => ({ requireAuthoritativeCloudRead: mock.read }));
const contact = { id: 'ali', name: 'Ali', kind: 'CUSTOMER', dueMinor: '60000', advanceMinor: '0', overdueMinor: '0' };
beforeEach(() => { vi.resetAllMocks(); mock.principal.id = 'owner'; mock.principal.organizationId = 'shop'; mock.read.mockResolvedValue(undefined); });
it('requires authoritative cloud access and scopes every RPC to the current shop', async () => {
  mock.rpc.mockResolvedValue({ data: contact, error: null });
  await partyService.write('shop', 'operation', 'PAYMENT', { partyId: 'ali', amountMinor: '60000' });
  expect(mock.read).toHaveBeenCalledWith(expect.objectContaining({ id: 'owner', organizationId: 'shop' }), 'customer and supplier records');
  expect(mock.rpc).toHaveBeenCalledWith('party_write', { p_org: 'shop', p_operation: 'operation', p_action: 'PAYMENT', p_data: { partyId: 'ali', amountMinor: '60000' } });
});
it('rejects an acknowledgement from an account that changed while the request was in flight', async () => {
  mock.rpc.mockImplementation(async () => { mock.principal.id = 'another-owner'; return { data: contact, error: null }; });
  await expect(partyService.write('shop', 'op', 'PAYMENT', {})).rejects.toMatchObject({ definitive: false });
});
it('never presents malformed balances or another contact statement as verified data', async () => {
  mock.rpc.mockResolvedValue({ data: { rows: [contact], summary: { ...contact, dueMinor: 60000 }, hasMore: false }, error: null });
  await expect(partyService.list('shop', {})).rejects.toThrow(/could not be verified/);
  mock.rpc.mockResolvedValue({ data: { contact, summary: contact, documents: [], payments: [] }, error: null });
  await expect(partyService.statement('shop', 'different-person')).rejects.toThrow(/could not be verified/);
});
it('retains an uncertain save identity when the returned receipt is incomplete', async () => {
  mock.rpc.mockResolvedValue({ data: { id: 'ali' }, error: null });
  await expect(partyService.write('shop', 'op', 'PAYMENT', {})).rejects.toBeInstanceOf(PartyRequestError);
  await expect(partyService.write('shop', 'op', 'PAYMENT', {})).rejects.toMatchObject({ definitive: false });
});
it('distinguishes a definitive schema/validation rejection from a transport failure', async () => {
  mock.rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'Function missing' } });
  await expect(partyService.write('shop', 'op', 'PAYMENT', {})).rejects.toMatchObject({ definitive: true });
  mock.rpc.mockResolvedValue({ data: null, error: { code: '', message: 'Fetch failed' } });
  await expect(partyService.write('shop', 'op', 'PAYMENT', {})).rejects.toMatchObject({ definitive: false });
});

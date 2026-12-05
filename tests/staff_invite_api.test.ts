import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const { rpc, generateLink } = vi.hoisted(() => ({ rpc: vi.fn(), generateLink: vi.fn() }));
vi.mock('@supabase/supabase-js', () => ({ createClient: (_url: string, key: string) => key === 'server-only-key' ? { auth: { admin: { generateLink } } } : { rpc } }));
import handler from '../api/staff-invite.js';
const link = 'https://tenant.supabase.co/auth/v1/verify?type=invite&token=private-token&redirect_to=https%3A%2F%2Fshop.example%2Fsignin';
function response() { return { statusCode: 0, output: '', headers: {} as Record<string, string>, setHeader(name: string, value: string) { this.headers[name] = value; }, end(value: string) { this.output = value; } }; }
const request = () => ({ method: 'POST', headers: { authorization: 'Bearer owner-session' }, body: { requestId: crypto.randomUUID(), email: 'staff@example.invalid', name: 'Shop staff', role: 'CASHIER' } });
describe('private owner invitation API', () => {
  beforeEach(() => {
    rpc.mockReset(); generateLink.mockReset(); vi.stubEnv('SUPABASE_URL', 'https://tenant.supabase.co'); vi.stubEnv('SUPABASE_ANON_KEY', 'public-key'); vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'server-only-key'); vi.stubEnv('SHOP_PRO_SITE_URL', 'https://shop.example');
    generateLink.mockResolvedValue({ data: { user: { id: 'staff-id' }, properties: { action_link: link } }, error: null });
  });
  afterEach(() => vi.unstubAllEnvs());
  it('returns a one-time invitation only after owner authorization and canonical membership completion', async () => {
    rpc.mockResolvedValueOnce({ data: { state: 'RESERVED', email: 'staff@example.invalid', userId: null, emailConfirmed: false }, error: null }).mockResolvedValueOnce({ data: { state: 'READY' }, error: null });
    const res = response(); await handler(request() as never, res as never);
    expect(res.statusCode).toBe(200); expect(JSON.parse(res.output).invitationLink).toBe(link); expect(res.headers['Cache-Control']).toBe('no-store');
    expect(rpc.mock.calls[0][0]).toBe('finance_staff_prepare'); expect(rpc.mock.calls[1]).toEqual(['finance_staff_finish', expect.objectContaining({ p_user: 'staff-id' })]);
    expect(generateLink).toHaveBeenCalledWith(expect.objectContaining({ type: 'invite', email: 'staff@example.invalid' }));
    expect(res.output).not.toContain('server-only-key');
  });
  it('does not create Auth links when owner MFA or tenant authorization fails', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'Owner MFA required' } });
    const res = response(); await handler(request() as never, res as never);
    expect(res.statusCode).toBe(403); expect(generateLink).not.toHaveBeenCalled();
  });
  it('withholds a generated link if membership completion loses authorization', async () => {
    rpc.mockResolvedValueOnce({ data: { state: 'RESERVED', email: 'staff@example.invalid', userId: null }, error: null }).mockResolvedValueOnce({ data: null, error: { message: 'Membership revoked' } });
    const res = response(); await handler(request() as never, res as never);
    expect(res.statusCode).toBe(403); expect(res.output).not.toContain('private-token');
  });
  it('does not generate a recovery link for an existing confirmed account', async () => {
    rpc.mockResolvedValueOnce({ data: { state: 'RESERVED', email: 'staff@example.invalid', userId: 'staff-id', emailConfirmed: true }, error: null }).mockResolvedValueOnce({ data: { state: 'READY' }, error: null });
    const res = response(); await handler(request() as never, res as never);
    expect(res.statusCode).toBe(200); expect(JSON.parse(res.output).invitationLink).toBeNull(); expect(generateLink).not.toHaveBeenCalled();
  });
});

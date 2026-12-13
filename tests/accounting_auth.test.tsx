import { StrictMode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAccountingAuth } from '../src/accounting/useAccountingAuth';

const mock = vi.hoisted(() => ({ getSession: vi.fn(), getUser: vi.fn(), assurance: vi.fn(), onAuth: vi.fn() }));
vi.mock('../src/lib/supabase', () => ({ isSupabaseConfigured: () => true, getSupabaseClient: () => ({ auth: {
  getSession: mock.getSession, getUser: mock.getUser, onAuthStateChange: mock.onAuth,
  mfa: { getAuthenticatorAssuranceLevel: mock.assurance },
} }) }));
const session = { access_token: 'test-token', user: { id: 'owner' } };
beforeEach(() => {
  vi.clearAllMocks();
  mock.getSession.mockResolvedValue({ data: { session } });
  mock.getUser.mockResolvedValue({ data: { user: session.user } });
  mock.assurance.mockResolvedValue({ data: { currentLevel: 'aal1', nextLevel: 'aal1' } });
  mock.onAuth.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
});
describe('accounting sign-in boundary', () => {
  it('requires server identity verification even when a cached session exists, including StrictMode', async () => {
    const hook = renderHook(() => useAccountingAuth(), { wrapper: StrictMode });
    await waitFor(() => expect(hook.result.current.phase).toBe('ready'));
    expect(mock.getUser).toHaveBeenCalledWith('test-token');
  });
  it('requires enrolled MFA before the accounting book can mount', async () => {
    mock.assurance.mockResolvedValue({ data: { currentLevel: 'aal1', nextLevel: 'aal2' } });
    const hook = renderHook(() => useAccountingAuth());
    await waitFor(() => expect(hook.result.current.phase).toBe('mfa'));
  });
  it('fails closed when the server user does not match the cached session', async () => {
    mock.getUser.mockResolvedValue({ data: { user: { id: 'different-owner' } } });
    const hook = renderHook(() => useAccountingAuth());
    await waitFor(() => expect(hook.result.current.phase).toBe('signed-out'));
    expect(hook.result.current.session).toBeNull();
  });
  it('does not reopen the book when sign-out races an identity request', async () => {
    let complete: (value: unknown) => void = () => {};
    mock.getUser.mockImplementation(() => new Promise(resolve => { complete = resolve; }));
    const hook = renderHook(() => useAccountingAuth());
    await waitFor(() => expect(mock.getUser).toHaveBeenCalled());
    const listener = mock.onAuth.mock.calls[0][0];
    await act(async () => { listener('SIGNED_OUT', null); await Promise.resolve(); complete({ data: { user: session.user } }); });
    await waitFor(() => expect(hook.result.current.phase).toBe('signed-out'));
    expect(hook.result.current.session).toBeNull();
  });
  it('keeps the same owner workspace mounted during routine token revalidation', async () => {
    const hook = renderHook(() => useAccountingAuth());
    await waitFor(() => expect(hook.result.current.phase).toBe('ready'));
    let complete: (value: unknown) => void = () => {};
    mock.getUser.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    await act(async () => { mock.onAuth.mock.calls[0][0]('TOKEN_REFRESHED', { ...session, access_token: 'refreshed-token' }); await Promise.resolve(); });
    expect(hook.result.current.phase).toBe('ready');
    await act(async () => { complete({ data: { user: session.user } }); });
    await waitFor(() => expect(hook.result.current.session?.access_token).toBe('refreshed-token'));
  });
});

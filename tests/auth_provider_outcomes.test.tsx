import React from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ signOut: vi.fn(), updateUser: vi.fn(), getUser: vi.fn(), updateProfile: vi.fn() }));
vi.mock('../src/lib/supabase', () => ({
  isSupabaseConfigured: () => true, hasActiveSupabaseSession: vi.fn(),
  getSupabaseClient: () => ({ auth: {
    getSession: async () => ({ data: { session: null } }), getUser: mocks.getUser,
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signOut: mocks.signOut, updateUser: mocks.updateUser,
  } }),
}));
vi.mock('../src/services/sqliteRepository', () => ({ sqliteRepository: {
  migrateLegacyLocalStorage: async () => {}, getLocalAuthAccount: async () => null, updateProfile: mocks.updateProfile,
} }));
vi.mock('../src/services/syncEngine', () => ({ syncEngine: { syncNow: async () => {} } }));
vi.mock('../src/services/demoModeService', () => ({
  setupDemoWorkspace: async () => ({ organization: { id: 'demo-shop' }, profile: {
    id: 'owner', organization_id: 'demo-shop', role: 'OWNER', full_name: 'Owner', is_active: true,
  } }), cleanupDemoWorkspace: async () => {}, resumeDemoWorkspace: vi.fn(),
}));
import { AuthProvider, useAuth } from '../src/context/AuthContext';
import { getSecurityPrincipal } from '../src/lib/security';

const wrapper = ({ children }: { children: React.ReactNode }) => <AuthProvider>{children}</AuthProvider>;
beforeEach(() => {
  vi.resetAllMocks();
  mocks.signOut.mockResolvedValue({ error: null });
  mocks.getUser.mockResolvedValue({ data: { user: { id: 'owner', user_metadata: {} } }, error: null });
  mocks.updateUser.mockResolvedValue({ error: null });
  mocks.updateProfile.mockResolvedValue(undefined);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('Auth provider mutation outcomes', () => {
  it('removes the rendered identity while remote sign-out is still pending, even with blocked storage', async () => {
    const { result } = renderHook(useAuth, { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await act(() => result.current.enterDemoMode());
    expect(result.current.user?.id).toBe('owner');
    let finish!: () => void;
    mocks.signOut.mockImplementation(() => new Promise<void>(resolve => { finish = resolve; }));
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Storage denied'); });
    let pending!: Promise<void>;
    act(() => { pending = result.current.signOut(); });
    expect(result.current.user).toBeNull();
    expect(result.current.organization.id).toBe('');
    expect(getSecurityPrincipal()).toBeNull();
    await act(async () => { finish(); await pending; });
    expect(result.current.user).toBeNull();
  });
  it('resets with the exact password and preserves Auth success after local cache failure', async () => {
    const { result } = renderHook(useAuth, { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    mocks.updateProfile.mockRejectedValue(new Error('Device quota exceeded'));
    let outcome: unknown;
    await act(async () => { outcome = await result.current.completePasswordReset(' spaced password '); });
    expect(outcome).toEqual({});
    expect(mocks.updateUser.mock.calls[0][0].password).toBe(' spaced password ');
    expect(mocks.updateProfile).toHaveBeenCalledWith({ id: 'owner', password_hash: null });
  });
});

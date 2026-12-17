import React from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({
  signOut: vi.fn(), updateUser: vi.fn(), getUser: vi.fn(), updateProfile: vi.fn(),
  getSession: vi.fn(), migrate: vi.fn(), getLocalAuthAccount: vi.fn(), getAssurance: vi.fn(),
  getSessionProfile: vi.fn(), getOrganization: vi.fn(),
}));
const cloudProfile = { id: "owner", organization_id: "shop", role: "OWNER", full_name: "Owner", is_active: true, email: "owner@example.test" };
vi.mock('../src/lib/supabase', () => ({
  isSupabaseConfigured: () => true, hasActiveSupabaseSession: vi.fn(),
  getSupabaseClient: () => ({ auth: {
    getSession: mocks.getSession, getUser: mocks.getUser,
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signOut: mocks.signOut, updateUser: mocks.updateUser,
    mfa: { getAuthenticatorAssuranceLevel: mocks.getAssurance },
  }, from: (table: string) => {
    const query = {
      select: () => query, eq: () => query,
      maybeSingle: async () => ({ data: table === "profiles" ? cloudProfile : { id: "shop" }, error: null }),
    };
    return query;
  } }),
}));
vi.mock('../src/services/sqliteRepository', () => ({ sqliteRepository: {
  migrateLegacyLocalStorage: mocks.migrate, getLocalAuthAccount: mocks.getLocalAuthAccount, updateProfile: mocks.updateProfile,
  getSessionProfile: mocks.getSessionProfile, getOrganization: mocks.getOrganization,
} }));
vi.mock('../src/services/cashbookRpc', () => ({ cashbookRpc: () => ({
  maybeSingle: async () => ({ data: { organization_id: "shop", organization_role: "OWNER" }, error: null }),
}) }));
vi.mock('../src/services/verifiedWorkspaceCache', () => ({ cacheVerifiedWorkspace: async () => {} }));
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
  localStorage.clear();
  mocks.getSession.mockResolvedValue({ data: { session: null }, error: null });
  mocks.getAssurance.mockResolvedValue({ data: { currentLevel: "aal1", nextLevel: "aal1" }, error: null });
  mocks.migrate.mockResolvedValue(undefined);
  mocks.getLocalAuthAccount.mockResolvedValue(null);
  mocks.getSessionProfile.mockResolvedValue(null);
  mocks.getOrganization.mockResolvedValue(null);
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

describe('Cloud session startup restoration', () => {
  const existingSession = { data: { session: { user: { id: "owner" } } }, error: null };

  it('restores a verified existing cloud session even if legacy cache migration fails', async () => {
    mocks.getSession.mockResolvedValue(existingSession);
    mocks.migrate.mockRejectedValue(new Error("Legacy cache unavailable"));
    const { result, unmount } = renderHook(useAuth, { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.user?.id).toBe("owner");
    expect(result.current.isCloudAccount).toBe(true);
    expect(result.current.sessionRestoreFailed).toBe(false);
    expect(mocks.getLocalAuthAccount).toHaveBeenCalledWith("owner");
    unmount();
    const reopened = renderHook(useAuth, { wrapper });
    await waitFor(() => expect(reopened.result.current.isLoading).toBe(false));
    expect(reopened.result.current.user?.id).toBe("owner");
  });

  it('preserves the device PIN lock for the restored cloud identity', async () => {
    mocks.getSession.mockResolvedValue(existingSession);
    mocks.getLocalAuthAccount.mockResolvedValue({ profile_id: "owner", organization_id: "shop", pin_hash: "hash" });
    const { result } = renderHook(useAuth, { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.user?.id).toBe("owner");
    expect(result.current.isLocked).toBe(true);
    expect(getSecurityPrincipal()).toBeNull();
  });

  it('preserves MFA requirements during restoration', async () => {
    mocks.getSession.mockResolvedValue(existingSession);
    mocks.getAssurance.mockResolvedValue({ data: { currentLevel: "aal1", nextLevel: "aal2" }, error: null });
    const { result } = renderHook(useAuth, { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.mfaChallengeRequired).toBe(true);
    expect(result.current.user).toBeNull();
    expect(result.current.sessionRestoreFailed).toBe(false);
  });

  it('offers retry rather than assuming sign-out after a temporary session retrieval failure', async () => {
    mocks.getSession.mockResolvedValue({ data: { session: null }, error: { name: "AuthRetryableFetchError", message: "Failed to fetch" } });
    const { result } = renderHook(useAuth, { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.sessionRestoreFailed).toBe(true);
    expect(getSecurityPrincipal()).toBeNull();
  });

  it('does not bypass security when reading the matching device PIN record fails', async () => {
    mocks.getSession.mockResolvedValue(existingSession);
    mocks.getLocalAuthAccount.mockRejectedValue(new Error("Device cache unavailable"));
    const { result } = renderHook(useAuth, { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.sessionRestoreFailed).toBe(true);
    expect(result.current.user).toBeNull();
    expect(mocks.getUser).not.toHaveBeenCalled();
  });

  it('does not restore an explicitly signed-out session', async () => {
    localStorage.setItem("yaqoob_signed_out", "true");
    mocks.getSession.mockResolvedValue(existingSession);
    const { result } = renderHook(useAuth, { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.user).toBeNull();
    expect(result.current.sessionRestoreFailed).toBe(false);
    expect(mocks.getSession).not.toHaveBeenCalled();
    expect(mocks.getUser).not.toHaveBeenCalled();
  });
});

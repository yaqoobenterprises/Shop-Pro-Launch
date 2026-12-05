import React, { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from '../src/context/AuthContext';
import { getSecurityPrincipal } from '../src/lib/security';

const mocks = vi.hoisted(() => ({
  listener: null as null | ((event: string, session: any) => void),
  user: { id: 'owner-1', identities: [{ provider: 'email' }] },
  profile: { id: 'owner-1', organization_id: 'shop-1', full_name: 'Owner', role: 'OWNER', is_active: true },
  member: { user_id: 'owner-1', organization_id: 'shop-1', role: 'OWNER', is_active: true } as any,
  organization: { id: 'shop-1', name: 'Yaqoob Enterprises' } as any,
  getUser: vi.fn(), signOut: vi.fn(), cache: vi.fn(),
}));
vi.mock('../src/services/syncEngine', () => ({ syncEngine: { syncNow: vi.fn() } }));
vi.mock('../src/services/sqliteRepository', () => ({ sqliteRepository: {
  migrateLegacyLocalStorage: vi.fn().mockResolvedValue(undefined),
  getLocalAuthAccount: vi.fn().mockResolvedValue(null),
  cacheVerifiedCloudIdentity: mocks.cache,
  upsertLocalAuthAccount: vi.fn().mockResolvedValue(undefined),
} }));
vi.mock('../src/lib/supabase', () => ({
  isSupabaseConfigured: () => true,
  hasActiveSupabaseSession: vi.fn().mockResolvedValue(true),
  getSupabaseClient: () => ({
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: { user: mocks.user } } }),
      getUser: mocks.getUser, signOut: mocks.signOut,
      onAuthStateChange: (listener: typeof mocks.listener) => {
        mocks.listener = listener;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      },
      mfa: { getAuthenticatorAssuranceLevel: vi.fn().mockResolvedValue({ data: { currentLevel: 'aal2', nextLevel: 'aal2' } }) },
    },
    from: (table: string) => {
      const builder = {
        select: () => builder, eq: () => builder,
        maybeSingle: async () => ({ data: table === 'profiles' ? mocks.profile : table === 'organization_members' ? mocks.member : mocks.organization, error: null }),
      };
      return builder;
    },
  }),
}));

function Probe() {
  const auth = useAuth();
  return <>
    <output aria-label="workspace">{JSON.stringify({ id: auth.user?.id, role: auth.role, shop: auth.organization.id, locked: auth.isLocked })}</output>
    {auth.error && <p role="alert">{auth.error}</p>}
    <button onClick={() => void auth.signOut()}>Sign out</button>
    <button onClick={() => void auth.signUp('someone@example.invalid', 'password', 'Name', 'Other shop').then(result => {
      if (!result.error) throw new Error('Public registration must be rejected');
    })}>Try signup</button>
  </>;
}
const open = () => render(<StrictMode><AuthProvider><Probe /></AuthProvider></StrictMode>);
const ready = () => waitFor(() => expect(screen.getByLabelText('workspace')).toHaveTextContent('"role":"OWNER"'));

beforeEach(() => {
  vi.clearAllMocks(); localStorage.clear();
  mocks.member = { user_id: 'owner-1', organization_id: 'shop-1', role: 'OWNER', is_active: true };
  mocks.organization = { id: 'shop-1', name: 'Yaqoob Enterprises' };
  mocks.getUser.mockResolvedValue({ data: { user: mocks.user }, error: null });
  mocks.signOut.mockResolvedValue({ error: null });
  mocks.cache.mockResolvedValue(undefined);
});
afterEach(() => { cleanup(); mocks.listener = null; });

describe('actual AuthProvider cloud authority', () => {
  it('restores verified membership under StrictMode without synthesizing a shop', async () => {
    open(); await ready();
    expect(getSecurityPrincipal()).toMatchObject({ id: 'owner-1', organizationId: 'shop-1', role: 'OWNER' });
    expect(mocks.cache).toHaveBeenCalledWith(mocks.organization, expect.objectContaining({ role: 'OWNER' }));
  });

  it('uses current membership role instead of a stale OWNER profile', async () => {
    mocks.member.role = 'CASHIER'; open();
    await waitFor(() => expect(screen.getByLabelText('workspace')).toHaveTextContent('"role":"CASHIER"'));
    expect(getSecurityPrincipal()?.role).toBe('CASHIER');
  });

  it.each([null, { user_id: 'owner-1', organization_id: 'shop-1', role: 'OWNER', is_active: false },
    { user_id: 'other-user', organization_id: 'shop-1', role: 'OWNER', is_active: true },
    { user_id: 'owner-1', organization_id: 'shop-1', role: 'ADMIN', is_active: true }])(
    'fails closed for missing, revoked, mismatched or unknown membership: %j', async member => {
      mocks.member = member; open();
      await screen.findByRole('alert'); expect(getSecurityPrincipal()).toBeNull();
      expect(screen.getByLabelText('workspace')).toHaveTextContent('"locked":true');
      expect(mocks.cache).not.toHaveBeenCalled();
    },
  );

  it('does not manufacture an organization when its cloud lookup fails', async () => {
    mocks.organization = null; open();
    expect(await screen.findByRole('alert')).toHaveTextContent('shop could not be verified');
    expect(getSecurityPrincipal()).toBeNull();
  });

  it('clears authority synchronously on external sign-out and preserves pending device work', async () => {
    open(); await ready(); localStorage.setItem('pending-device-work', 'preserved');
    act(() => { expect(mocks.listener?.('SIGNED_OUT', null)).toBeUndefined(); });
    expect(getSecurityPrincipal()).toBeNull();
    expect(screen.getByLabelText('workspace')).toHaveTextContent('"role":null');
    expect(localStorage.getItem('pending-device-work')).toBe('preserved');
  });

  it('prevents an in-flight activation from restoring authority after sign-out', async () => {
    let finish!: (value: any) => void;
    mocks.getUser.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    open(); await waitFor(() => expect(mocks.getUser).toHaveBeenCalled());
    act(() => { mocks.listener?.('SIGNED_OUT', null); });
    await act(async () => { finish({ data: { user: mocks.user }, error: null }); });
    expect(getSecurityPrincipal()).toBeNull();
    expect(screen.getByLabelText('workspace')).toHaveTextContent('"locked":true');
  });

  it('clears local authority before a delayed remote sign-out finishes', async () => {
    open(); await ready(); mocks.signOut.mockImplementation(() => new Promise(() => {}));
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(getSecurityPrincipal()).toBeNull();
    expect(screen.getByLabelText('workspace')).toHaveTextContent('"role":null');
  });

  it('defers nested work from auth callbacks and refreshes a changed membership', async () => {
    open(); await ready(); mocks.member.role = 'CASHIER';
    const before = mocks.getUser.mock.calls.length;
    act(() => { expect(mocks.listener?.('TOKEN_REFRESHED', { user: mocks.user })).toBeUndefined(); });
    expect(mocks.getUser).toHaveBeenCalledTimes(before);
    await waitFor(() => expect(screen.getByLabelText('workspace')).toHaveTextContent('"role":"CASHIER"'));
  });
});

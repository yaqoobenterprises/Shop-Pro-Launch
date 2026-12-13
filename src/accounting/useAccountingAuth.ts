import { useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase';

export type AccountingAuthState = { phase: 'loading' | 'signed-out' | 'mfa' | 'ready' | 'recovery'; session: Session | null; error: string };
const signedOut: AccountingAuthState = { phase: 'signed-out', session: null, error: '' };

export function useAccountingAuth() {
  const [state, setState] = useState<AccountingAuthState>({ ...signedOut, phase: 'loading' });
  const epoch = useRef(0);
  const current = useRef(state); current.current = state;
  useEffect(() => {
    let active = true;
    if (!isSupabaseConfigured()) { setState(signedOut); return; }
    const client = getSupabaseClient();
    const check = async (session: Session | null, recovery = false, background = false) => {
      const request = ++epoch.current;
      if (!background) setState({ phase: 'loading', session: null, error: '' });
      if (!session) { if (active && request === epoch.current) setState(signedOut); return; }
      try {
        const verified = await client.auth.getUser(session.access_token);
        if (verified.error || verified.data.user?.id !== session.user.id) throw new Error('Sign in again to verify your identity.');
        const assurance = await client.auth.mfa.getAuthenticatorAssuranceLevel();
        if (assurance.error || !assurance.data) throw new Error('Could not verify your security settings. Retry sign-in.');
        if (active && request === epoch.current) setState({
          phase: assurance.data.nextLevel === 'aal2' && assurance.data.currentLevel !== 'aal2' ? 'mfa' : recovery ? 'recovery' : 'ready',
          session, error: '',
        });
      } catch (error) {
        if (active && request === epoch.current) setState({ ...signedOut, error: error instanceof Error ? error.message : 'Could not verify your session.' });
      }
    };
    const { data } = client.auth.onAuthStateChange((event, session) => {
      // Auth callbacks must return before calling other Supabase auth methods.
      ++epoch.current;
      const background = event === 'TOKEN_REFRESHED' && current.current.phase === 'ready' && current.current.session?.user.id === session?.user.id;
      if (!background) setState({ phase: 'loading', session: null, error: '' });
      queueMicrotask(() => { if (active) void check(session, event === 'PASSWORD_RECOVERY', background); });
    });
    const initialGeneration = epoch.current;
    void client.auth.getSession().then(({ data: initial, error }) => {
      if (active && epoch.current === initialGeneration) {
        if (error) setState({ ...signedOut, error: 'Could not restore your session. Sign in again.' });
        else void check(initial.session);
      }
    });
    return () => { active = false; data.subscription.unsubscribe(); };
  }, []);
  return state;
}

export async function verifyAccountingMfa(code: string) {
  if (!/^\d{6}$/.test(code)) throw new Error('Enter the six-digit authenticator code.');
  const client = getSupabaseClient();
  const factors = await client.auth.mfa.listFactors();
  if (factors.error) throw new Error('Could not load your authenticator. Retry.');
  const factor = factors.data.totp.find(item => item.status === 'verified');
  if (!factor) throw new Error('No verified authenticator is available for this account.');
  const challenge = await client.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
  if (challenge.error) throw new Error('The code could not be verified. Try a new code.');
}

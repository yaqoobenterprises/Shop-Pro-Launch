import { useState, type FormEvent } from 'react';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { ShopProMark } from './ui/ShopProMark';
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase';
import { verifyAccountingMfa, type AccountingAuthState } from './useAccountingAuth';
import './auth.css';

export function AccountingSignIn({ auth, onLocalReview }: { auth: AccountingAuthState; onLocalReview?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [reset, setReset] = useState(false);
  const configured = isSupabaseConfigured();
  const mfa = auth.phase === 'mfa';
  const recovery = auth.phase === 'recovery';
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true); setError(''); setMessage('');
    try {
      const client = getSupabaseClient();
      if (mfa) await verifyAccountingMfa(String(form.get('code') || ''));
      else if (recovery) {
        const password = String(form.get('password') || '');
        if (password.length < 12) throw new Error('Use at least 12 characters for your new password.');
        const result = await client.auth.updateUser({ password });
        if (result.error) throw new Error('Could not change your password. Request another recovery link.');
        await client.auth.signOut(); window.history.replaceState(null, '', window.location.pathname);
        setMessage('Password changed. Sign in with your new password.');
      } else if (reset) {
        const result = await client.auth.resetPasswordForEmail(String(form.get('email')), { redirectTo: window.location.origin });
        if (result.error) throw new Error('Could not send a recovery link. Please retry.');
        setMessage('If this address has an account, you will receive a password recovery link.');
      } else {
        const result = await client.auth.signInWithPassword({ email: String(form.get('email') || '').trim(), password: String(form.get('password') || '') });
        if (result.error) throw new Error('Sign-in failed. Check your email and password, then retry.');
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The request could not be completed.'); }
    finally { setBusy(false); }
  }
  return <main className="accounting-auth">
    <div className="aa-brand"><ShopProMark /><span>Shop Pro<span className="aa-brand-detail">ACCOUNTING</span></span></div>
    <section className="aa-sign-in" aria-labelledby="sign-in-title">
      <span className="aa-eyebrow">YOUR BUSINESS, IN BALANCE</span>
      <h1 id="sign-in-title">{mfa ? 'Verify your sign-in' : recovery ? 'Set a new password' : reset ? 'Recover your account' : 'Welcome to your books.'}</h1>
      <p>{mfa ? 'Enter the code from your authenticator to open your financial records.' : 'A clear record of what you earn, what you owe, and where your business stands.'}</p>
      {(error || auth.error) && <div className="aa-auth-error" role="alert">{error || auth.error}</div>}
      {message && <div className="aa-auth-message" role="status">{message}</div>}
      {auth.phase === 'loading' ? <p role="status">Verifying your session…</p> : <form onSubmit={submit}>
        {mfa ? <label>Authenticator code<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required autoFocus /></label> : <>
          {!recovery && <label>Email address<input name="email" type="email" autoComplete="email" required disabled={!configured} /></label>}
          {(!reset || recovery) && <label>{recovery ? 'New password' : 'Password'}<input name="password" type="password" autoComplete={recovery ? 'new-password' : 'current-password'} minLength={recovery ? 12 : undefined} required disabled={!configured} /></label>}
        </>}
        <button className="aa-primary" disabled={busy || !configured}>{busy ? 'Please wait…' : mfa ? 'Verify and continue' : recovery ? 'Save new password' : reset ? 'Send recovery link' : 'Sign in'}<ArrowRight size={16} /></button>
      </form>}
      {auth.phase === 'signed-out' && <>
        <button className="aa-text-button" onClick={() => { setReset(!reset); setError(''); setMessage(''); }}>{reset ? 'Back to sign in' : 'Forgot password?'}</button>
      </>}
      {(mfa || recovery) && <button className="aa-text-button" onClick={() => void getSupabaseClient().auth.signOut()}>Cancel and sign out</button>}
      {onLocalReview && <div className="aa-review"><button className="aa-secondary" onClick={onLocalReview}>Open local review</button><p>Private to this browser. Review the new workspace and validate an import before the cloud cutover.</p></div>}
      {!configured && !onLocalReview && <div className="aa-auth-error" role="alert">Cloud sign-in has not been configured for this deployment.</div>}
    </section>
    <footer><ShieldCheck size={15} />Owner access · PKR · Pakistan</footer>
  </main>;
}

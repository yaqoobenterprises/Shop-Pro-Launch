import { Component, Suspense, lazy, useState, type ReactNode } from 'react';
import { AccountingSignIn } from './AccountingSignIn';
import { useAccountingAuth } from './useAccountingAuth';
import { getSupabaseClient } from '../lib/supabase';
const AccountingBook = lazy(() => import('./AccountingBook').then(module => ({ default: module.AccountingBook })));

class AccountingBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (this.state.failed) return <main className="accounting-auth"><section className="aa-sign-in"><h1>The workspace could not display</h1><p>Your saved financial records have not been changed. Reload the page to reopen the books.</p><button className="aa-primary" onClick={() => window.location.reload()}>Reload workspace</button></section></main>;
    return this.props.children;
  }
}

export default function AccountingApp() {
  const auth = useAccountingAuth();
  const [local, setLocal] = useState(false);
  const [signOutError, setSignOutError] = useState('');
  async function signOut() {
    setLocal(false); setSignOutError('');
    const { error } = await getSupabaseClient().auth.signOut();
    if (error) setSignOutError('Sign-out could not complete. Reconnect and retry.');
  }
  if (!local && auth.phase !== 'ready') return <AccountingSignIn auth={{ ...auth, error: signOutError || auth.error }} onLocalReview={import.meta.env.DEV ? () => setLocal(true) : undefined} />;
  return <AccountingBoundary><Suspense fallback={<main className="accounting-auth"><p role="status">Opening your books…</p></main>}>
    <AccountingBook key={local ? 'local-review' : auth.session!.user.id} local={local} ownerId={local ? undefined : auth.session!.user.id}
      userName={local ? 'Local review' : auth.session!.user.email || 'Owner'} onSignOut={() => { if (local) setLocal(false); else void signOut(); }} />
  </Suspense></AccountingBoundary>;
}

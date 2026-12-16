import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LandingPage } from '../src/components/landing/LandingPage';
import { AuthScreen } from '../src/components/auth/LockScreen';
import { MfaChallengeScreen } from '../src/components/auth/MfaChallengeScreen';
import { WorkspaceErrorBoundary } from '../src/components/common/WorkspaceErrorBoundary';
import { WorkspaceOpening } from '../src/components/common/WorkspaceOpening';
import App from '../src/App';

const auth = vi.hoisted(() => ({
  isLoading: false, isLocked: false, user: null, isPasswordRecovery: false,
  mfaChallengeRequired: false, isDemoMode: false,
  organization: { id: 'test-shop', currency: 'PKR', currency_symbol: 'Rs', timezone: 'Asia/Karachi', country: 'PK' },
  enterDemoMode: vi.fn(), clearError: vi.fn(),
  verifyMfaChallenge: vi.fn(), cancelMfaChallenge: vi.fn(),
  resetConnectionAndSession: vi.fn(),
}));
vi.mock('../src/context/AuthContext', () => ({
  AuthProvider: ({ children }: React.PropsWithChildren) => children,
  useAuth: () => auth,
}));
vi.mock('../src/context/AppContext', () => ({
  AppProvider: ({ children }: React.PropsWithChildren) => children,
  useApp: () => ({}),
}));

afterEach(() => {
  cleanup(); vi.restoreAllMocks();
  document.documentElement.classList.remove('dark');
  document.documentElement.removeAttribute('data-theme');
  auth.isLoading = false;
});

describe('public entry', () => {
  it('routes sign-in and account creation to their intended modes', () => {
    const open = vi.fn();
    render(<LandingPage onOpenAuth={open} onTryDemo={vi.fn()} />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Sign in', exact: true })[0]);
    fireEvent.click(screen.getAllByRole('button', { name: 'Create account', exact: true })[0]);
    expect(open.mock.calls).toEqual([['signIn'], ['signUp']]);
    expect(screen.getByRole('region', { name: 'Sample accounting workspace' })).toHaveAccessibleDescription('Illustrative figures, not live transactions.');
    expect(screen.getByRole('table', { name: /Illustrative monthly/ })).toBeInTheDocument();
  });

  it('removes redundant landing copy while preserving the public actions', () => {
    render(<LandingPage onOpenAuth={vi.fn()} onTryDemo={vi.fn()} />);
    for (const label of [
      'Inside Shop Pro', 'Income, expenses and balances, together.',
      'Sample shop. No account needed.', 'Sample shop', 'Overview · October',
      'Sample data', 'Sample monthly Cash Book activity', 'Sample entries',
      'Illustration only · no live transactions',
    ]) {
      expect(screen.queryByText(label, { exact: true })).not.toBeInTheDocument();
    }
    expect(screen.queryByText(/©.*Shop Pro/)).not.toBeInTheDocument();
    expect(screen.getByRole('contentinfo')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Sign in', exact: true })).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Try demo' })).not.toHaveAttribute('aria-describedby');
  });

  it('prevents duplicate demo setup while pending, then allows retry after failure', async () => {
    let reject!: (reason: Error) => void;
    const open = vi.fn().mockImplementationOnce(() => new Promise<void>((_, fail) => { reject = fail; }))
      .mockResolvedValueOnce(undefined);
    render(<LandingPage onOpenAuth={vi.fn()} onTryDemo={open} />);
    fireEvent.click(screen.getByRole('button', { name: 'Try demo' }));
    const pending = screen.getByRole('button', { name: 'Opening demo…' });
    expect(pending).toBeDisabled(); expect(pending).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(pending);
    expect(open).toHaveBeenCalledOnce();
    await act(async () => reject(new Error('Unavailable')));
    expect(screen.getByRole('alert')).toHaveTextContent('Please try again');
    fireEvent.click(screen.getByRole('button', { name: 'Try demo' }));
    await waitFor(() => expect(open).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('identifies the next theme action and persists the choice', () => {
    render(<LandingPage onOpenAuth={vi.fn()} onTryDemo={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Switch to dark mode' }));
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
    expect(localStorage.getItem('yaqoob-theme')).toBe('dark');
    fireEvent.click(screen.getByRole('button', { name: 'Switch to light mode' }));
    expect(document.documentElement).toHaveAttribute('data-theme', 'light');
  });

  it('returns from sign-in and account creation through the actual application gate', async () => {
    render(<App />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Sign in', exact: true })[0]);
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Back to home' }));
    expect(screen.getByRole('button', { name: 'Try demo' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
    expect(screen.queryByLabelText('Email address')).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: 'Create account', exact: true })[0]);
    expect(await screen.findByRole('heading', { name: 'Create account' })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Back to home' }));
    expect(screen.getByRole('button', { name: 'Try demo' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });

  it('keeps essential account access controls without redundant support copy', () => {
    render(<AuthScreen initialMode="signUp" />);
    expect(screen.getByRole('heading', { name: 'Create account' })).toBeInTheDocument();
    expect(screen.getByLabelText('Full name')).toBeInTheDocument();
    expect(screen.getByLabelText('Business name')).toBeInTheDocument();
    expect(screen.queryByText('Having trouble signing in?')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in', exact: true }));
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }));
    expect(screen.getByRole('heading', { name: 'Reset your password' })).toBeInTheDocument();
  });

  it('preserves MFA validation, verification and error feedback with minimal copy', async () => {
    auth.verifyMfaChallenge.mockResolvedValueOnce({ success: false, error: 'Invalid code' });
    render(<MfaChallengeScreen />);
    const code = screen.getByRole('textbox', { name: 'Verification code' });
    const submit = screen.getByRole('button', { name: 'Verify and continue' });
    expect(code).toHaveAccessibleDescription('Enter the 6-digit code from your authenticator app.');
    expect(screen.queryByText('Use the latest code.')).not.toBeInTheDocument();
    expect(screen.queryByText('Open your authenticator app for a sign-in code.')).not.toBeInTheDocument();
    expect(submit).toBeDisabled();
    fireEvent.paste(code, { clipboardData: { getData: () => '123 456' } });
    expect(code).toHaveValue('123456');
    expect(code.parentElement?.querySelectorAll('span[aria-hidden=true]')).toHaveLength(6);
    fireEvent.click(submit);
    await waitFor(() => expect(auth.verifyMfaChallenge).toHaveBeenCalledWith('123456'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid code');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel and sign out' }));
    expect(auth.cancelMfaChallenge).toHaveBeenCalled();
  });

  it('announces a slow session restoration without a fake percentage or app controls', async () => {
    auth.isLoading = true;
    render(<App />);
    expect(screen.queryByRole('status', { name: /Loading workspace/ })).toBeNull();
    expect(await screen.findByRole('status', { name: /Loading workspace/ })).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try demo' })).toBeNull();
  });
});

describe('workspace rendering recovery', () => {
  it('retries a recoverable render failure without clearing pending work or reloading', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let fail = true;
    function View() { if (fail) throw new Error('Transient screen failure'); return <h2>Cashbook ready</h2>; }
    localStorage.setItem('test-pending-work', 'retained');
    render(<WorkspaceErrorBoundary><View /></WorkspaceErrorBoundary>);
    expect(screen.getByRole('alert')).toHaveTextContent('This screen could not open');
    expect(screen.getByRole('button', { name: 'Reload workspace' })).toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByRole('heading', { name: 'Cashbook ready' })).toBeInTheDocument();
    expect(localStorage.getItem('test-pending-work')).toBe('retained');
  });

  it('keeps a persistent failure contained with manual recovery actions', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    function View(): React.ReactNode { throw new Error('Persistent screen failure'); }
    render(<WorkspaceErrorBoundary><View /></WorkspaceErrorBoundary>);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reload workspace' })).toBeInTheDocument();
    expect(screen.getByText(/Unsaved form changes/)).toBeInTheDocument();
  });

  it('supports the caller’s localized loading label after the placeholder delay', async () => {
    render(<WorkspaceOpening label="Opening your shop" />);
    expect(await screen.findByRole('status', { name: 'Opening your shop' })).toBeInTheDocument();
  });
});

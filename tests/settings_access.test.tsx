import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthScreen } from '../src/components/auth/LockScreen';
import { AppearancePicker } from '../src/components/settings/AppearancePicker';
import { RecoveryTools } from '../src/components/settings/RecoveryTools';

const auth = vi.hoisted(() => ({
  signIn: vi.fn(), signUp: vi.fn(), signInWithGoogle: vi.fn(), sendPasswordReset: vi.fn(),
  completePasswordReset: vi.fn(), cancelPasswordReset: vi.fn(), resetConnectionAndSession: vi.fn(),
  clearError: vi.fn(), isPasswordRecovery: false, error: null,
}));
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../src/i18n', async () => {
  const { en } = await import('../src/i18n/en');
  return { useI18n: () => ({ t: (key: keyof typeof en) => en[key] || key }) };
});

beforeEach(() => { vi.clearAllMocks(); auth.isPasswordRecovery = false; });
afterEach(() => { cleanup(); window.history.replaceState(null, '', '/'); });

describe('account access', () => {
  it('allows an existing shorter password to reach the sign-in provider', async () => {
    auth.signIn.mockResolvedValue({error:'Test response'});
    render(<AuthScreen />);
    fireEvent.change(screen.getByLabelText('Email address'),{target:{value:'owner@example.com'}});
    const password=screen.getByLabelText('Password');
    expect(password).toHaveAttribute('minlength','1');
    fireEvent.change(password,{target:{value:'legacy'}});
    fireEvent.submit(password.closest('form')!);
    await waitFor(()=>expect(auth.signIn).toHaveBeenCalledWith('owner@example.com','legacy'));
  });
  it('requires the new-password minimum on recovery fields before requesting a change', async () => {
    auth.isPasswordRecovery=true;
    render(<AuthScreen />);
    const password=screen.getByLabelText('New password');
    expect(password).toHaveAttribute('minlength','12');
    fireEvent.change(password,{target:{value:'eight123'}});
    fireEvent.change(screen.getByLabelText('Confirm new password'),{target:{value:'eight123'}});
    fireEvent.submit(password.closest('form')!);
    expect(await screen.findByRole('alert')).toHaveTextContent('12 characters');
    expect(auth.completePasswordReset).not.toHaveBeenCalled();
  });
  it('reveals a password without submitting and preserves the email after failure', async () => {
    auth.signIn.mockResolvedValue({ error: 'Unable to sign in. Check your details.' });
    render(<AuthScreen />);
    expect(screen.getByRole('heading', { name: 'Welcome back' })).toHaveFocus();
    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'owner@example.com' } });
    screen.getByLabelText('Password').focus();
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'test-only-password' } });
    expect(screen.getByLabelText('Password')).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Show password' }));
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'text');
    expect(auth.signIn).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole('button', { name: 'Sign in', exact: true }).at(-1)!);
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Check your details'));
    expect(screen.getByLabelText('Email address')).toHaveValue('owner@example.com');
  });

  it('uses the entered email for a reset link without submitting sign-in', async () => {
    auth.sendPasswordReset.mockResolvedValue({});
    render(<AuthScreen />);
    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'owner@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }));
    expect(screen.getByRole('heading', { name: 'Reset your password' })).toHaveFocus();
    expect(screen.queryByLabelText('Password')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
    await waitFor(() => expect(auth.sendPasswordReset).toHaveBeenCalledWith('owner@example.com'));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/email/i));
    expect(auth.signIn).not.toHaveBeenCalled();
  });

  it('labels both recovery fields and rejects a mismatch before changing the password', async () => {
    auth.isPasswordRecovery = true;
    render(<AuthScreen />);
    const password = screen.getByLabelText('New password');
    const confirmation = screen.getByLabelText('Confirm new password');
    fireEvent.change(password, { target: { value: 'test-only-one' } });
    fireEvent.change(confirmation, { target: { value: 'test-only-two' } });
    fireEvent.submit(password.closest('form')!);
    expect(await screen.findByRole('alert')).toHaveTextContent('do not match');
    expect(auth.completePasswordReset).not.toHaveBeenCalled();
    auth.completePasswordReset.mockResolvedValue({});
    fireEvent.change(confirmation, { target: { value: 'test-only-one' } });
    fireEvent.submit(password.closest('form')!);
    await waitFor(() => expect(auth.completePasswordReset).toHaveBeenCalledWith('test-only-one'));
  });

  it('keeps OAuth diagnostics behind an expandable summary without claiming a cause', () => {
    window.history.replaceState(null, '', '/?error=access_denied');
    render(<AuthScreen />);
    expect(screen.getByRole('alert')).toHaveTextContent('Google sign-in was declined');
    const summary = screen.getByText('Technical details');
    expect(summary.closest('details')).not.toHaveAttribute('open');
    expect(window.location.search).toBe('');
  });

  it('does not decode an already decoded OAuth error a second time', () => {
    window.history.replaceState(null, '', '/?error=oauth_error&error_description=Retry%20after%20100%25');
    render(<AuthScreen />);
    expect(screen.getByRole('alert')).toHaveTextContent('Retry after 100%');
  });
});

describe('settings choices', () => {
  it('identifies the selected theme and requests a change', () => {
    const change = vi.fn();
    render(<AppearancePicker appearance="light" onChange={change} />);
    expect(screen.getByRole('button', { name: 'Light' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Dark' }));
    expect(change).toHaveBeenCalledWith('dark');
  });

  it('routes recovery and record actions separately', () => {
    const device = vi.fn(), restore = vi.fn(), records = vi.fn(), register = vi.fn();
    render(<RecoveryTools exportingDevice={false} restoringDevice={false} exportingRecords={false}
      onExportDevice={device} onRestoreDevice={restore} onExportRecords={records} onImport={register} />);
    fireEvent.click(screen.getByRole('button', { name: 'Download recovery file' }));
    fireEvent.click(screen.getByRole('button', { name: 'Restore from file' }));
    fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
    fireEvent.click(screen.getByRole('button', { name: 'Export JSON' }));
    fireEvent.click(screen.getByRole('button', { name: 'Import register' }));
    expect(device).toHaveBeenCalledOnce(); expect(restore).toHaveBeenCalledOnce();
    expect(records.mock.calls).toEqual([['csv'], ['json']]); expect(register).toHaveBeenCalledOnce();
    const exportDetails = screen.getByText(/Cloud records, including voided entries. Record exports are not a complete database backup/);
    expect(exportDetails).not.toBeVisible();
    fireEvent.click(screen.getByText('Export details'));
    expect(exportDetails).toBeVisible();
  });

  it('blocks conflicting recovery actions and duplicate exports while working', () => {
    const action = vi.fn();
    render(<RecoveryTools exportingDevice restoringDevice={false} exportingRecords
      onExportDevice={action} onRestoreDevice={action} onExportRecords={action} onImport={action} />);
    for (const name of ['Preparing…', 'Restore from file', 'Export CSV', 'Export JSON']) {
      expect(screen.getByRole('button', { name })).toBeDisabled();
      fireEvent.click(screen.getByRole('button', { name }));
    }
    expect(action).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent('Preparing export');
  });
});

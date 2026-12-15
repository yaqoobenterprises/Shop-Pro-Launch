import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppProvider, useApp } from '../src/context/AppContext';
import { useLedgerRefresh } from '../src/hooks/useLedgerRefresh';
import { LOCAL_LEDGER_CHANGE_EVENT } from '../src/lib/ledgerRefresh';

vi.mock('../src/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'sample-owner' } }) }));
vi.mock('../src/services/ledgerService', () => ({
  OFFLINE_SYNC_COMPLETE_EVENT: 'sample-sync-complete',
  ledgerService: { subscribeToLiveTransactions: () => () => {} },
}));
function View({ read }: { read: () => Promise<unknown> }) {
  const { refreshData } = useApp();
  useLedgerRefresh(read);
  return <button onClick={refreshData}>Expense acknowledged</button>;
}
afterEach(() => vi.useRealTimers());
describe('local posting refresh contract', () => {
  it('refreshes a mounted ledger view after local acknowledgement and coalesces rapid signals', async () => {
    vi.useFakeTimers();
    const read = vi.fn().mockResolvedValue(undefined);
    render(<AppProvider><View read={read} /></AppProvider>);
    const action = screen.getByRole('button', { name: 'Expense acknowledged' });
    fireEvent.click(action); fireEvent.click(action); fireEvent.click(action);
    expect(read).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(121); });
    expect(read).toHaveBeenCalledOnce();
  });
  it('re-reads after an in-flight read finishes instead of running overlapping reads', async () => {
    vi.useFakeTimers();
    let finish: () => void;
    const read = vi.fn().mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }))
      .mockResolvedValue(undefined);
    render(<AppProvider><View read={read} /></AppProvider>);
    fireEvent.click(screen.getByRole('button'));
    await act(async () => { await vi.advanceTimersByTimeAsync(121); });
    fireEvent.click(screen.getByRole('button'));
    await act(async () => { await vi.advanceTimersByTimeAsync(121); });
    expect(read).toHaveBeenCalledOnce();
    await act(async () => { finish!(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(121); });
    expect(read).toHaveBeenCalledTimes(2);
  });
  it('removes local listeners and scheduled reads when a view closes', async () => {
    vi.useFakeTimers();
    const read = vi.fn().mockResolvedValue(undefined);
    const { unmount } = render(<AppProvider><View read={read} /></AppProvider>);
    fireEvent.click(screen.getByRole('button'));
    unmount();
    window.dispatchEvent(new Event(LOCAL_LEDGER_CHANGE_EVENT));
    await act(async () => { await vi.advanceTimersByTimeAsync(121); });
    expect(read).not.toHaveBeenCalled();
  });
});

describe('Full-screen settings navigation', () => {
  it('keeps the previous workspace selected while settings is open and returns to it', () => {
    function Navigation() {
      const { currentView, settingsOpen, closeSettings, setCurrentView } = useApp();
      return <><output>{currentView}</output><output>{settingsOpen ? 'Settings open' : 'Workspace open'}</output>
        <button onClick={() => setCurrentView('chat')}>Cash Book</button>
        <button onClick={() => setCurrentView('settings')}>Settings</button>
        <button onClick={closeSettings}>Back</button></>;
    }
    render(<AppProvider><Navigation /></AppProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Cash Book' }));
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.getByText('Settings open')).toBeInTheDocument();
    expect(screen.getByText('chat')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByText('Workspace open')).toBeInTheDocument();
    expect(screen.getByText('chat')).toBeInTheDocument();
  });
});

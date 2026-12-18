import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppProvider, useApp } from '../src/context/AppContext';
import { useLedgerRefresh } from '../src/hooks/useLedgerRefresh';
import { LOCAL_LEDGER_CHANGE_EVENT } from '../src/lib/ledgerRefresh';
import { ledgerService, OFFLINE_SYNC_COMPLETE_EVENT } from '../src/services/ledgerService';
import { WorkspaceReadProvider, useWorkspaceReadCache } from '../src/context/WorkspaceReadCache';

vi.mock('../src/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'sample-owner' } }) }));
vi.mock('../src/services/ledgerService', () => ({
  OFFLINE_SYNC_COMPLETE_EVENT: 'sample-sync-complete',
  ledgerService: { subscribeToLiveTransactions: vi.fn(() => () => {}) },
}));
function View({ read }: { read: () => Promise<unknown> }) {
  const { refreshData } = useApp();
  useLedgerRefresh(read);
  return <button onClick={refreshData}>Expense acknowledged</button>;
}
afterEach(() => vi.useRealTimers());
describe('local posting refresh contract', () => {
  it('keeps the open page and its cached data stable on tab return, reconnect and idle time', async () => {
    vi.useFakeTimers();
    const read = vi.fn().mockResolvedValue(undefined);
    let cache!: NonNullable<ReturnType<typeof useWorkspaceReadCache>>;
    function Workspace() {
      cache = useWorkspaceReadCache()!;
      return <View read={read} />;
    }
    render(<WorkspaceReadProvider><AppProvider><Workspace /></AppProvider></WorkspaceReadProvider>);
    await cache.fetch('loaded-entries', async () => ['saved entry']);
    const visibility = vi.spyOn(document, 'visibilityState', 'get');
    try {
      visibility.mockReturnValue('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
      visibility.mockReturnValue('visible');
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('pageshow'));
      window.dispatchEvent(new Event('online'));
      window.dispatchEvent(new Event('shop-pro:cloud-session-ready'));
      window.dispatchEvent(new CustomEvent(OFFLINE_SYNC_COMPLETE_EVENT, { detail: { syncedCount: 0, errors: [] } }));
      window.dispatchEvent(new CustomEvent(OFFLINE_SYNC_COMPLETE_EVENT, { detail: { syncedCount: 0, errors: ['unavailable'] } }));
      window.dispatchEvent(new Event(OFFLINE_SYNC_COMPLETE_EVENT));
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
      expect(read).not.toHaveBeenCalled();
      expect(cache.get('loaded-entries')).toEqual(['saved entry']);
      expect(ledgerService.subscribeToLiveTransactions).not.toHaveBeenCalled();
      await act(async () => { await vi.advanceTimersByTimeAsync(10 * 60 * 1000); });
      expect(read).not.toHaveBeenCalled();
    } finally { visibility.mockRestore(); }
  });

  it('updates the page and invalidates snapshots when queued work actually posts', async () => {
    vi.useFakeTimers();
    const read = vi.fn().mockResolvedValue(undefined);
    let cache!: NonNullable<ReturnType<typeof useWorkspaceReadCache>>;
    function Workspace() {
      cache = useWorkspaceReadCache()!;
      return <View read={read} />;
    }
    render(<WorkspaceReadProvider><AppProvider><Workspace /></AppProvider></WorkspaceReadProvider>);
    await cache.fetch('accounts', async () => 100);
    window.dispatchEvent(new CustomEvent(OFFLINE_SYNC_COMPLETE_EVENT, { detail: { syncedCount: 1, errors: [] } }));
    expect(cache.get('accounts')).toBeUndefined();
    await act(async () => { await vi.advanceTimersByTimeAsync(121); });
    expect(read).toHaveBeenCalledOnce();
  });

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


describe('Separate account ledger navigation', () => {
  it('routes journal and settlement away from the Cash Book', () => {
    function Navigation() {
      const { currentView, setCurrentView, startPersonEntry, personEntry } = useApp();
      return <><output>{currentView}</output><output>{personEntry?.action || 'No settlement'}</output>
        <button onClick={()=>setCurrentView('chart' as typeof currentView)}>Chart</button>
        <button onClick={()=>startPersonEntry({personId:'party', action:'RECEIVE'})}>Receive</button>
        <button onClick={()=>setCurrentView('chat')}>Cash Book</button></>;
    }
    render(<AppProvider><Navigation /></AppProvider>);
    fireEvent.click(screen.getByRole('button',{name:'Chart'}));
    expect(screen.getByText('chart',{selector:'output'})).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Receive'}));
    expect(screen.getByText('journal',{selector:'output'})).toBeInTheDocument();
    expect(screen.getByText('RECEIVE',{selector:'output'})).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Cash Book'}));
    expect(screen.getByText('chat',{selector:'output'})).toBeInTheDocument();
    expect(screen.getByText('No settlement',{selector:'output'})).toBeInTheDocument();
  });
  it('opens the account code in the Ledgers workspace and clears it when entering from the sidebar', () => {
    function Navigation() {
      const { currentView, accountSection, setCurrentView, openAccountLedger, ledgerTarget } = useApp();
      return <><output>{currentView}</output><output>{accountSection}</output><output>{ledgerTarget.number || 'No account selected'}</output>
        <button onClick={() => setCurrentView('credit')}>Receivables</button>
        <button onClick={() => openAccountLedger({ number: '1100-000001' })}>View ledger</button>
        <button onClick={() => setCurrentView('ledgers')}>Ledgers</button></>;
    }
    render(<AppProvider><Navigation /></AppProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Receivables' }));
    expect(screen.getByText('accounts')).toBeInTheDocument();
    expect(screen.getByText('receivables', { exact: true, selector: 'output' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'View ledger' }));
    expect(screen.getByText('ledgers', { exact: true, selector: 'output' })).toBeInTheDocument();
    expect(screen.getByText('1100-000001')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ledgers', exact: true }));
    expect(screen.getByText('No account selected')).toBeInTheDocument();
  });
});

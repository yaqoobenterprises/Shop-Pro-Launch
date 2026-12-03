import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatView } from '../src/components/chat/ChatView';
import { ledgerService } from '../src/services/ledgerService';
import { SEED_CATEGORIES } from '../src/parser';

const showToast = vi.fn(), setCurrentView = vi.fn();
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner', role: 'OWNER' } }) }));
vi.mock('../src/context/AppContext', () => ({ useApp: () => ({ showToast, setCurrentView, entryMode: 'chat', newEntryRequestId: 0 }) }));
vi.mock('../src/components/chat/ChatComposer', () => ({ ChatComposer: ({ onSend }: { onSend: (value: string) => Promise<void> }) =>
  <><textarea id="ledger-entry" aria-label="Entry input" /><button onClick={() => void onSend('PRINT 300')}>Review parsed input</button></> }));
vi.mock('../src/components/chat/ConfirmationModal', () => ({ ConfirmationModal: ({ result, onConfirmSingle }: {
  result: unknown; onConfirmSingle: (entry: unknown, account: string) => Promise<void>;
}) => <button onClick={() => void onConfirmSingle(result, 'cash')}>Post reviewed entry</button> }));
vi.mock('../src/components/chat/ChatFeed', () => ({ ChatFeed: () => null }));
vi.mock('../src/services/ledgerService', () => ({ OFFLINE_SYNC_COMPLETE_EVENT: 'offline-sync-complete', ledgerService: {
  getTransactionsForDate: vi.fn(), getDailySummary: vi.fn(), getTransactionDrafts: vi.fn(),
  getPaymentAccounts: vi.fn(), getParserCategories: vi.fn(), getSuggestedParserCategories: vi.fn(),
  createTransactionDraft: vi.fn(), postTransactionDraft: vi.fn(), voidTransaction: vi.fn(),
  subscribeToLiveTransactions: vi.fn(() => () => {}),
} }));
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(ledgerService.getTransactionsForDate).mockResolvedValue([]);
  vi.mocked(ledgerService.getDailySummary).mockResolvedValue({ business_date: '2026-12-03', income_paisa: 30000,
    expense_paisa: 0, net_profit_paisa: 30000, capital_in_paisa: 0, withdrawal_paisa: 0,
    adjustment_in_paisa: 0, adjustment_out_paisa: 0, transaction_count: 1 });
  vi.mocked(ledgerService.getTransactionDrafts).mockResolvedValue([]);
  vi.mocked(ledgerService.getPaymentAccounts).mockResolvedValue([{ id: 'cash', is_active: true, is_default: true }] as never);
  vi.mocked(ledgerService.getParserCategories).mockResolvedValue(SEED_CATEGORIES);
  vi.mocked(ledgerService.getSuggestedParserCategories).mockResolvedValue(SEED_CATEGORIES);
  vi.mocked(ledgerService.createTransactionDraft).mockResolvedValue({ id: 'draft' } as never);
  vi.mocked(ledgerService.postTransactionDraft).mockResolvedValue({ isQueuedOffline: false,
    transaction: { id: 'posted', updated_at: 'ack-version' } } as never);
});
async function post() {
  render(<ChatView />);
  fireEvent.click(screen.getByRole('button', { name: 'Review parsed input' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Post reviewed entry' }));
  return screen.findByRole('button', { name: 'Undo', exact: true });
}
describe('Cashbook Undo service boundary', () => {
  it('passes the acknowledged version once and completes even if follow-up reads remain pending', async () => {
    let finish!: () => void;
    vi.mocked(ledgerService.voidTransaction).mockImplementation(() => new Promise<void>(resolve => { finish = resolve; }));
    const undo = await post();
    fireEvent.click(undo); fireEvent.click(undo);
    expect(ledgerService.voidTransaction).toHaveBeenCalledExactlyOnceWith('posted', 'Immediate undo from Cashbook', 'ack-version');
    vi.mocked(ledgerService.getDailySummary).mockReturnValue(new Promise(() => {}));
    await act(async () => finish());
    await waitFor(() => expect(screen.queryByText('Undoing entry…')).toBeNull());
    expect(showToast).toHaveBeenCalledWith('success', 'Entry undone', 'The entry was voided. Its history is retained.');
    expect(screen.getByText('Loading entries…')).toBeTruthy();
  });

  it('routes an uncertain failure to Entries without automatically resubmitting it', async () => {
    vi.mocked(ledgerService.voidTransaction).mockRejectedValue(new Error('Connection lost.'));
    const undo = await post();
    fireEvent.click(undo);
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Review entries' }));
    expect(setCurrentView).toHaveBeenCalledWith('sales');
    expect(ledgerService.voidTransaction).toHaveBeenCalledTimes(1);
  });
});

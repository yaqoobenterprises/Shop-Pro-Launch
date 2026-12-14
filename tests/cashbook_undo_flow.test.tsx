import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CashbookView } from '../src/components/chat/CashbookView';
import { ledgerService } from '../src/services/ledgerService';
import { SEED_CATEGORIES } from '../src/parser';

const setCurrentView = vi.fn();
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner', role: 'OWNER' } }) }));
vi.mock('../src/context/AppContext', () => ({ useApp: () => ({ setCurrentView, newEntryRequestId: 0 }) }));
vi.mock('../src/services/ledgerService', () => ({ OFFLINE_SYNC_COMPLETE_EVENT: 'offline-sync-complete', ledgerService: {
  getTransactionsForDate: vi.fn(), getTransactionDrafts: vi.fn(),
  getPaymentAccounts: vi.fn(), getParserCategories: vi.fn(),
  createTransactionDraft: vi.fn(), postTransactionDraft: vi.fn(), voidTransaction: vi.fn(),
  subscribeToLiveTransactions: vi.fn(() => () => {}),
} }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(ledgerService.subscribeToLiveTransactions).mockReturnValue(() => {});
  vi.mocked(ledgerService.getTransactionsForDate).mockResolvedValue([]);
  vi.mocked(ledgerService.getTransactionDrafts).mockResolvedValue([]);
  vi.mocked(ledgerService.getPaymentAccounts).mockResolvedValue([{ id: 'cash', name: 'Till', is_active: true, is_default: true }] as never);
  vi.mocked(ledgerService.getParserCategories).mockResolvedValue(SEED_CATEGORIES);
  vi.mocked(ledgerService.createTransactionDraft).mockResolvedValue({ id: 'draft' } as never);
  vi.mocked(ledgerService.postTransactionDraft).mockResolvedValue({ isQueuedOffline: false,
    transaction: { id: 'posted', updated_at: 'ack-version' } } as never);
});

async function fill(type = 'Income') {
  render(<CashbookView />);
  const form = within(screen.getByRole('form', { name: 'New Cash Book entry' }));
  await waitFor(() => expect(form.getByRole('combobox', { name: 'Account' })).toHaveTextContent('Till'));
  fireEvent.click(form.getByRole('button', { name: type, exact: true }));
  fireEvent.change(form.getByRole('textbox', { name: 'Amount' }), { target: { value: '300.50' } });
  const post = form.getByRole('button', { name: 'Post entry' });
  return { form, post };
}

describe('Inline Cash Book posting', () => {
  it('posts capital as a contribution without opening a review dialog', async () => {
    const { form, post } = await fill('Capital');
    expect(form.queryByLabelText(/Category/)).toBeNull();
    fireEvent.click(post);
    await screen.findByText('Entry posted.');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(ledgerService.createTransactionDraft).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      type: 'capital_in', amountPaisa: 30050, categoryId: null,
    }), 'owner');
    expect(ledgerService.postTransactionDraft).toHaveBeenCalledExactlyOnceWith('draft', 'cash');
  });

  it('retries the same draft and account if posting fails after creating a draft', async () => {
    vi.mocked(ledgerService.postTransactionDraft).mockRejectedValueOnce(new Error('Could not confirm posting.'));
    const { post } = await fill();
    fireEvent.click(post);
    await screen.findByText('Could not confirm posting.');
    fireEvent.click(screen.getByRole('button', { name: 'Retry posting' }));
    await screen.findByText('Entry posted.');
    expect(ledgerService.createTransactionDraft).toHaveBeenCalledTimes(1);
    expect(vi.mocked(ledgerService.postTransactionDraft).mock.calls).toEqual([['draft', 'cash'], ['draft', 'cash']]);
  });

  it('passes the acknowledged version to Undo once and leaves the register available', async () => {
    let finish!: () => void;
    vi.mocked(ledgerService.voidTransaction).mockImplementation(() => new Promise<void>(resolve => { finish = resolve; }));
    const { post } = await fill();
    fireEvent.click(post);
    const undo = await screen.findByRole('button', { name: 'Undo' });
    fireEvent.click(undo); fireEvent.click(undo);
    expect(ledgerService.voidTransaction).toHaveBeenCalledExactlyOnceWith('posted', 'Immediate undo from Cashbook', 'ack-version');
    vi.mocked(ledgerService.getTransactionsForDate).mockReturnValue(new Promise(() => {}));
    await act(async () => finish());
    await waitFor(() => expect(screen.getByText('Entry undone.')).toBeTruthy());
    expect(screen.getByText('Loading entries…')).toBeTruthy();
  });

  it('surfaces an uncertain Undo with an Entries route and no automatic retry', async () => {
    vi.mocked(ledgerService.voidTransaction).mockRejectedValue(new Error('Connection lost.'));
    const { post } = await fill();
    fireEvent.click(post);
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Undo could not be verified.');
    fireEvent.click(screen.getByRole('button', { name: 'All transactions' }));
    expect(setCurrentView).toHaveBeenCalledWith('sales');
    expect(ledgerService.voidTransaction).toHaveBeenCalledTimes(1);
  });
});

describe('Cash Book custom controls', () => {
  it('uses blank amount, accessible account and category menus and a custom calendar', async () => {
    render(<CashbookView />);
    const form = within(screen.getByRole('form', { name: 'New Cash Book entry' }));
    const amount = form.getByRole('textbox', { name: 'Amount' });
    expect(amount).toHaveValue('');
    expect(amount).not.toHaveAttribute('placeholder');
    const account = form.getByRole('combobox', { name: 'Account' });
    await waitFor(() => expect(account).toHaveTextContent('Till'));
    fireEvent.click(account);
    fireEvent.click(await screen.findByRole('option', { name: 'Till' }));
    expect(account).toHaveTextContent('Till');
    fireEvent.click(form.getByRole('combobox', { name: 'Category' }));
    fireEvent.click(await screen.findByRole('option', { name: 'No category' }));
    fireEvent.click(form.getByRole('combobox', { name: 'Date', exact: true }));
    expect(await screen.findByRole('dialog', { name: 'Date calendar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous month' })).toBeInTheDocument();
  });
});

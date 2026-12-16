import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountsView } from '../src/components/accounts/AccountsView';
import { ledgerService, OFFLINE_SYNC_COMPLETE_EVENT } from '../src/services/ledgerService';
import type { LedgerAccount } from '../src/types/ledger';
import { LOCAL_LEDGER_CHANGE_EVENT } from '../src/lib/ledgerRefresh';

vi.mock('../src/services/ledgerService', () => ({
  OFFLINE_SYNC_COMPLETE_EVENT: 'sample-sync',
  ledgerService: { subscribeToLiveTransactions: vi.fn(() => () => {}), getPaymentAccounts: vi.fn(), updatePaymentAccount: vi.fn(), createPaymentAccount: vi.fn() },
}));
const sampleAccounts = () => [
  { id: 'cash', name: 'Counter cash', type: 'CASH', balance_paisa: 125050, is_active: true, is_default: true },
  { id: 'bank', name: 'Shop bank', type: 'BANK', balance_paisa: 0, is_active: true, is_default: false },
] as LedgerAccount[];
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(ledgerService.getPaymentAccounts).mockResolvedValue(sampleAccounts());
  vi.mocked(ledgerService.updatePaymentAccount).mockResolvedValue(false);
  vi.mocked(ledgerService.createPaymentAccount).mockResolvedValue({ account: sampleAccounts()[0], isQueuedOffline: false });
});
async function ready() {
  render(<AccountsView />);
  return screen.findByRole('article', { name: 'Counter cash' });
}
describe('account recovery and keyboard editing', () => {
  it('retains balances when the connection returns without any posted changes', async () => {
    await ready();
    vi.mocked(ledgerService.getPaymentAccounts).mockRejectedValue(new Error('Should not reload'));
    await act(async () => {
      window.dispatchEvent(new Event('online'));
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('shop-pro:cloud-session-ready'));
      window.dispatchEvent(new CustomEvent(OFFLINE_SYNC_COMPLETE_EVENT, { detail: { syncedCount: 0, errors: [] } }));
      window.dispatchEvent(new Event(OFFLINE_SYNC_COMPLETE_EVENT));
      await new Promise(resolve => setTimeout(resolve, 150));
    });
    expect(ledgerService.getPaymentAccounts).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('article', { name: 'Counter cash' })).toHaveTextContent('Rs 1,250.50');
    expect(screen.queryByRole('button', { name: 'Retry loading' })).toBeNull();
  });

  it('groups a compact active balance and both account actions below the heading', async () => {
    const records = sampleAccounts();
    records.push({ ...records[0], id: 'old', name: 'Archived cash', balance_paisa: 99900, is_active: false, is_default: false });
    vi.mocked(ledgerService.getPaymentAccounts).mockResolvedValue(records);
    await ready();
    const summary = screen.getByRole('region', { name: 'Account summary' });
    expect(within(summary).getByText('Active account total')).toBeInTheDocument();
    expect(within(summary).getByText('Rs 1,250.50')).toBeInTheDocument();
    const actions = within(summary).getByRole('group', { name: 'Account management' });
    const add = within(actions).getByRole('button', { name: 'New account' });
    const transfer = within(actions).getByRole('button', { name: 'Move money' });
    const heading = screen.getByRole('heading', { name: 'Accounts', exact: true });
    expect(heading.closest('header')).not.toContainElement(add);
    expect(transfer).toBeEnabled();
    fireEvent.click(transfer);
    expect(screen.getByRole('dialog', { name: 'Move money' })).toBeInTheDocument();
    expect(ledgerService.createPaymentAccount).not.toHaveBeenCalled();
    expect(ledgerService.updatePaymentAccount).not.toHaveBeenCalled();
  });
  it('keeps an older missing-name record readable and lets the user repair its name', async () => {
    vi.mocked(ledgerService.getPaymentAccounts).mockResolvedValue([{ ...sampleAccounts()[0], name: undefined }] as unknown as LedgerAccount[]);
    render(<AccountsView />);
    const card = await screen.findByRole('article', { name: 'Account name unavailable' });
    expect(within(card).getByRole('heading')).toHaveTextContent('Account name unavailable');
    fireEvent.click(within(card).getByRole('button', { name: 'Edit Account name unavailable' }));
    expect(within(card).getByRole('textbox', { name: 'Account name unavailable account name' })).toHaveValue('');
  });
  it('retries a failed initial read without claiming a zero balance', async () => {
    vi.mocked(ledgerService.getPaymentAccounts).mockRejectedValueOnce(new Error('sample unavailable'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<AccountsView />);
    const retry = await screen.findByRole('button', { name: 'Retry loading' });
    expect(screen.getByLabelText('Amount unavailable')).toHaveTextContent('—');
    expect(screen.queryByText('Accounts are unavailable')).not.toBeInTheDocument();
    fireEvent.click(retry);
    expect(await screen.findByRole('article', { name: 'Counter cash' })).toHaveTextContent('Rs 1,250.50');
    expect(screen.queryByText('Accounts are unavailable')).not.toBeInTheDocument();
    expect(ledgerService.getPaymentAccounts).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Accounts', exact: true })).toHaveFocus());
    log.mockRestore();
  });
  it('focuses the visible name field and cancels with Escape back to the edit control', async () => {
    const card = await ready();
    const edit = within(card).getByRole('button', { name: 'Edit Counter cash' });
    fireEvent.click(edit);
    const input = within(card).getByRole('textbox', { name: 'Counter cash account name' });
    expect(input).toHaveFocus();
    fireEvent.change(input, { target: { value: 'Uncommitted name' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(within(card).getByRole('heading')).toHaveTextContent('Counter cash');
    expect(edit).toHaveFocus();
    expect(ledgerService.updatePaymentAccount).not.toHaveBeenCalled();
  });
  it('hides stale amounts and offers only retry when a read after a local change fails', async () => {
    await ready();
    vi.mocked(ledgerService.getPaymentAccounts).mockRejectedValueOnce(new Error('sample refresh failure'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(screen.queryByRole('button', { name: 'Refresh payment-account balances' })).toBeNull();
    act(() => { window.dispatchEvent(new Event(LOCAL_LEDGER_CHANGE_EVENT)); });
    const retry = await screen.findByRole('button', { name: 'Retry loading' });
    expect(screen.getByRole('article', { name: 'Counter cash' })).not.toHaveTextContent('Rs 1,250.50');
    expect(screen.queryByText('Previously loaded accounts may be out of date.')).not.toBeInTheDocument();
    expect(screen.getAllByLabelText('Amount unavailable').every(node => node.textContent === '—')).toBe(true);
    fireEvent.click(retry);
    await waitFor(() => expect(screen.getByRole('article', { name: 'Counter cash' })).toHaveTextContent('Rs 1,250.50'));
    log.mockRestore();
  });
  it('keeps an unsuccessful rename editable, linked to its error, and safely retries', async () => {
    const card = await ready();
    const edit = within(card).getByRole('button', { name: 'Edit Counter cash' });
    fireEvent.click(edit);
    const input = within(card).getByRole('textbox', { name: 'Counter cash account name' });
    const form = within(card).getByRole('form', { name: 'Rename Counter cash' });
    fireEvent.change(input, { target: { value: '  ' } });
    fireEvent.submit(form);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(document.getElementById(input.getAttribute('aria-describedby')!)).toHaveTextContent('Enter an account name.');
    expect(ledgerService.updatePaymentAccount).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: 'Counter till' } });
    vi.mocked(ledgerService.updatePaymentAccount).mockRejectedValueOnce(new Error('Name change could not be confirmed. Try again.'));
    fireEvent.submit(form);
    expect(await within(card).findByRole('alert')).toHaveTextContent('Name change could not be confirmed');
    await waitFor(() => expect(input).toBeEnabled());
    expect(input).toHaveValue('Counter till');
    expect(input).toHaveFocus();
    vi.mocked(ledgerService.updatePaymentAccount).mockResolvedValueOnce(true);
    fireEvent.submit(form);
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Rename Counter cash' })).not.toBeInTheDocument());
    expect(screen.getByRole('status')).toHaveTextContent('Account change saved offline');
    expect(ledgerService.updatePaymentAccount).toHaveBeenLastCalledWith('cash', { name: 'Counter till' });
    await waitFor(() => expect(edit).toHaveFocus());
  });
  it('explains a blocked deactivation on touch/keyboard activation without submitting it', async () => {
    const card = await ready();
    const action = within(card).getByRole('button', { name: 'Deactivate Counter cash' });
    expect(action).toHaveAttribute('aria-disabled', 'true');
    expect(action).not.toBeDisabled();
    fireEvent.click(action);
    const reason = within(card).getByRole('status');
    expect(reason).toHaveTextContent("Move this account's balance before deactivating it.");
    expect(action).toHaveAttribute('aria-describedby', reason.id);
    expect(ledgerService.updatePaymentAccount).not.toHaveBeenCalled();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });
  it('keeps the last active account and permits reactivation through the existing service', async () => {
    const accounts = sampleAccounts(); accounts[0].balance_paisa = 0; accounts[1].is_active = false;
    vi.mocked(ledgerService.getPaymentAccounts).mockResolvedValue(accounts);
    const card = await ready();
    fireEvent.click(within(card).getByRole('button', { name: 'Deactivate Counter cash' }));
    expect(within(card).getByRole('status')).toHaveTextContent('Keep at least one active account.');
    const reactivate = screen.getByRole('button', { name: 'Reactivate Shop bank' });
    fireEvent.click(reactivate);
    await waitFor(() => expect(ledgerService.updatePaymentAccount).toHaveBeenCalledWith('bank', { is_active: true }));
    expect(await screen.findByText('Account reactivated.')).toBeInTheDocument();
    await waitFor(() => expect(reactivate).toHaveFocus());
    expect(ledgerService.getPaymentAccounts).toHaveBeenLastCalledWith({ includeInactive: true, requireCloudSource: true });
  });
  it('locks submitted account fields and preserves them if creation fails', async () => {
    await ready();
    let fail!: (error: Error) => void;
    vi.mocked(ledgerService.createPaymentAccount).mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; }));
    fireEvent.click(screen.getByRole('button', { name: 'New account' }));
    const dialog = screen.getByRole('dialog', { name: 'Add an account' });
    const name = within(dialog).getByRole('combobox', { name: 'Account name' });
    const opening = within(dialog).getByRole('textbox', { name: 'Opening balance' });
    fireEvent.change(name, { target: { value: 'Petty cash' } });
    fireEvent.change(opening, { target: { value: '0.50' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add account' }));
    expect(name).toBeDisabled(); expect(opening).toBeDisabled();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(dialog).toBeInTheDocument();
    await act(async () => fail(new Error('Account could not be added. Try again.')));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Account could not be added');
    expect(within(dialog).getByRole('alert')).toHaveFocus();
    expect(name).toHaveValue('Petty cash'); expect(opening).toHaveValue('0.50');
    expect(name).toBeEnabled(); expect(opening).toBeEnabled();
    expect(ledgerService.createPaymentAccount).toHaveBeenCalledOnce();
    expect(ledgerService.createPaymentAccount).toHaveBeenCalledWith({ name: 'Petty cash', type: 'CASH', openingBalancePaisa: 50 });
  });
  it.each(['0', '0.00'])('accepts an explicit zero opening balance: %s', async openingAmount => {
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'New account' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Account name' }), { target: { value: 'Reserve' } });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Opening balance' }), { target: { value: openingAmount } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add account' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(ledgerService.createPaymentAccount).toHaveBeenCalledWith({ name: 'Reserve', type: 'CASH', openingBalancePaisa: 0 });
  });
  it.each(['-0.01', '0.001', '90,071,992,547,409.92'])('rejects an unsupported opening balance without posting: %s', async openingAmount => {
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'New account' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Account name' }), { target: { value: 'Reserve' } });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Opening balance' }), { target: { value: openingAmount } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add account' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Enter a valid opening balance.');
    expect(ledgerService.createPaymentAccount).not.toHaveBeenCalled();
  });
  it('acknowledges a queued account creation as pending rather than confirmed', async () => {
    await ready();
    vi.mocked(ledgerService.createPaymentAccount).mockResolvedValueOnce({ account: sampleAccounts()[0], isQueuedOffline: true });
    fireEvent.click(screen.getByRole('button', { name: 'New account' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Account name' }), { target: { value: 'Reserve' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add account' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Account pending on this device.');
    expect(screen.queryByText('Account added.')).not.toBeInTheDocument();
  });
});

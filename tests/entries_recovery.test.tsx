import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TransactionsExplorerView } from '../src/components/sales/TransactionsExplorerView';
import { ledgerService } from '../src/services/ledgerService';
import * as utils from '../src/lib/utils';
import { LOCAL_LEDGER_CHANGE_EVENT } from '../src/lib/ledgerRefresh';
import type { Transaction } from '../src/types/ledger';

vi.mock('../src/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'sample-owner', role: 'OWNER' } }) }));
vi.mock('../src/services/ledgerService', () => ({
  OFFLINE_SYNC_COMPLETE_EVENT: 'sample-sync',
  ledgerService: { getCategories: vi.fn(), getPaymentAccounts: vi.fn(), getFilteredTransactions: vi.fn(), getAllFilteredTransactions: vi.fn(), voidTransaction: vi.fn(), subscribeToLiveTransactions: vi.fn() },
}));
const entry = (patch: Partial<Transaction> = {}): Transaction => ({
  id: 'sample-entry', type: 'expense', amount_paisa: 50, category_id: 'supplies', category_name: 'Supplies',
  account_id: 'cash', account_name: 'Counter cash', business_date: '2026-12-03',
  device_entry_time: '2026-12-03T08:00:00Z', raw_text: 'Courier delivery', status: 'active',
  idempotency_key: 'sample-posting', created_by: 'sample-owner', created_by_name: 'Sample owner',
  created_at: '2026-12-03T08:00:00Z', updated_at: '2026-12-03T08:00:00Z', ...patch,
});
beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(utils, 'exportToCSV').mockImplementation(() => {});
  vi.mocked(ledgerService.getCategories).mockResolvedValue([]);
  vi.mocked(ledgerService.getPaymentAccounts).mockResolvedValue([]);
  vi.mocked(ledgerService.getFilteredTransactions).mockResolvedValue({ transactions: [entry()], count: 1 });
  vi.mocked(ledgerService.subscribeToLiveTransactions).mockReturnValue(() => {});
  vi.mocked(ledgerService.getAllFilteredTransactions).mockResolvedValue([entry()]);
});
afterEach(() => vi.restoreAllMocks());
async function ready() {
  render(<TransactionsExplorerView />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Export CSV' })).toBeEnabled());
}
describe('Entries recovery, pagination and export', () => {
  it('paginates a 668-entry history and exports all rows while retaining exact money and search scope', async () => {
    const records = Array.from({ length: 668 }, (_, i) => entry({ id: `entry-${i}`, raw_text: `Receipt ${i}`,
      amount_paisa: i === 2 ? Number.MAX_SAFE_INTEGER : 50, business_date: i < 12 ? '2026-12-15' : '2026-12-14' }));
    const matching = (query?: string) => records.filter(row => !query || row.raw_text.includes(query));
    vi.mocked(ledgerService.getFilteredTransactions).mockImplementation(async filter => {
      const rows = matching(filter?.searchQuery);
      return { transactions: rows.slice(filter?.offset || 0, (filter?.offset || 0) + 25), count: rows.length };
    });
    vi.mocked(ledgerService.getAllFilteredTransactions).mockImplementation(async filter => matching(filter?.searchQuery));
    await ready();
    expect(within(screen.getByRole('list', { name: 'Transaction records' })).getAllByRole('button')).toHaveLength(25);
    expect(screen.getByText('Page 1 of 27')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
    await waitFor(() => expect(utils.exportToCSV).toHaveBeenCalledOnce());
    const rows = vi.mocked(utils.exportToCSV).mock.calls[0][2];
    expect(rows).toHaveLength(668);
    expect(rows[2][5]).toBe('90071992547409.91');
    fireEvent.click(screen.getByRole('button', { name: 'Next transaction page' }));
    await screen.findByText('Page 2 of 27');
    expect(ledgerService.getFilteredTransactions).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 25 }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Search transactions' }), { target: { value: 'Receipt 667' } });
    await screen.findByText('Page 1 of 1');
    expect(within(screen.getByRole('list', { name: 'Transaction records' })).getAllByRole('button')).toHaveLength(1);
    expect(ledgerService.getFilteredTransactions).toHaveBeenLastCalledWith(expect.objectContaining({ searchQuery: 'Receipt 667', offset: 0 }));
  });
  it('keeps entries usable when category filters fail, and retries only the supporting read', async () => {
    vi.mocked(ledgerService.getCategories).mockRejectedValueOnce(new Error('Synthetic category failure'));
    await ready();
    expect(screen.getByRole('list', { name: 'Transaction records' })).toHaveTextContent('Courier delivery');
    expect(screen.queryByText('Records unavailable')).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Search transactions' }), { target: { value: 'Courier' } });
    await waitFor(() => expect(ledgerService.getFilteredTransactions).toHaveBeenLastCalledWith(expect.objectContaining({ searchQuery: 'Courier', offset: 0 })));
    const reads = vi.mocked(ledgerService.getFilteredTransactions).mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Retry categories' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Retry categories' })).not.toBeInTheDocument());
    expect(screen.getByRole('textbox', { name: 'Search transactions' })).toHaveValue('Courier');
    expect(ledgerService.getFilteredTransactions).toHaveBeenCalledTimes(reads);
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Search transactions' })).toHaveFocus());
  });
  it('starts a changed search on the first page, including when Enter is not pressed', async () => {
    vi.mocked(ledgerService.getFilteredTransactions).mockImplementation(async filter => ({ transactions: [entry()], count: filter?.searchQuery ? 1 : 50 }));
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Next transaction page' }));
    await waitFor(() => expect(screen.getByText('Page 2 of 2')).toBeInTheDocument());
    fireEvent.change(screen.getByRole('textbox', { name: 'Search transactions' }), { target: { value: 'Courier' } });
    await waitFor(() => expect(screen.getByText('Page 1 of 1')).toBeInTheDocument());
    const queries = vi.mocked(ledgerService.getFilteredTransactions).mock.calls.map(([filter]) => filter).filter(filter => filter?.searchQuery === 'Courier');
    expect(queries.length).toBeGreaterThan(0);
    expect(queries.every(filter => filter?.offset === 0)).toBe(true);
  });
  it('recovers to the last valid page when an acknowledged change shrinks the result', async () => {
    let count = 26;
    vi.mocked(ledgerService.getFilteredTransactions).mockImplementation(async filter => ({ transactions: filter?.offset && count === 25 ? [] : [entry()], count }));
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Next transaction page' }));
    await waitFor(() => expect(screen.getByText('Page 2 of 2')).toBeInTheDocument());
    count = 25;
    window.dispatchEvent(new Event(LOCAL_LEDGER_CHANGE_EVENT));
    await waitFor(() => expect(screen.getByText('Page 1 of 1')).toBeInTheDocument());
    expect(screen.getByRole('list', { name: 'Transaction records' })).toHaveTextContent('Courier delivery');
    expect(ledgerService.getFilteredTransactions).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 0 }));
  });
  it('shows unavailable counts on read failure and retries with the search retained', async () => {
    await ready();
    vi.mocked(ledgerService.getFilteredTransactions).mockRejectedValueOnce(new Error('Synthetic read failure'));
    fireEvent.change(screen.getByRole('textbox', { name: 'Search transactions' }), { target: { value: 'Courier' } });
    expect(await screen.findByRole('button', { name: 'Retry transactions' })).toBeInTheDocument();
    expect(screen.queryByText('Count unavailable')).not.toBeInTheDocument();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.queryByText('0 records')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry transactions' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Export CSV' })).toBeEnabled());
    expect(screen.getByRole('textbox', { name: 'Search transactions' })).toHaveValue('Courier');
  });
  it('exports every exact minor unit and appends account/direction fields without reordering existing columns', async () => {
    await ready();
    vi.mocked(ledgerService.getAllFilteredTransactions).mockResolvedValue([entry({ type: 'adjustment', adjustment_dir: 'out', amount_paisa: Number.MAX_SAFE_INTEGER })]);
    fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
    await waitFor(() => expect(utils.exportToCSV).toHaveBeenCalledOnce());
    const [, headers, rows] = vi.mocked(utils.exportToCSV).mock.calls[0];
    expect(headers.slice(-4)).toEqual(['Account ID', 'Account', 'Adjustment Direction', 'Posted Account Change (Paisa)']);
    expect(rows[0][5]).toBe('90071992547409.91');
    expect(utils.serializeCSV(headers, rows)).toContain('"90071992547409.91"');
    expect(rows[0].slice(-4)).toEqual(['cash', 'Counter cash', 'out', -Number.MAX_SAFE_INTEGER]);
    expect(await screen.findByRole('status')).toHaveTextContent('CSV download requested for 1 entry.');
  });
  it('guards a pending export from duplicate requests and reports an empty result', async () => {
    await ready();
    let finish!: (transactions: Transaction[]) => void;
    vi.mocked(ledgerService.getAllFilteredTransactions).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const exportButton = screen.getByRole('button', { name: 'Export CSV' });
    act(() => { fireEvent.click(exportButton); fireEvent.click(exportButton); });
    expect(ledgerService.getAllFilteredTransactions).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Preparing CSV…' })).toBeDisabled();
    await act(async () => finish([]));
    expect(screen.getByRole('status')).toHaveTextContent('No matching entries were found');
    expect(utils.exportToCSV).not.toHaveBeenCalled();
  });
  it('keeps an export failure useful and allows an explicit retry', async () => {
    await ready();
    vi.mocked(ledgerService.getAllFilteredTransactions).mockRejectedValueOnce(new Error('Synthetic export failure'));
    fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('CSV export could not be completed');
    expect(utils.exportToCSV).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
    await waitFor(() => expect(utils.exportToCSV).toHaveBeenCalledOnce());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
  it('retains the reason on void failure, guards busy dismissal, and returns Cancel to the originating receipt row', async () => {
    await ready();
    const view = within(screen.getByRole('list', { name: 'Transaction records' })).getByRole('button', { name: /View receipt for Courier delivery/ });
    view.focus(); fireEvent.click(view);
    fireEvent.click(screen.getByRole('button', { name: 'Void entry', exact: true }));
    const reason = await screen.findByRole('textbox', { name: 'Reason for voiding' });
    expect(reason).toHaveFocus();
    fireEvent.change(reason, { target: { value: 'Wrong amount' } });
    let fail!: (error: Error) => void;
    vi.mocked(ledgerService.voidTransaction).mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; }));
    fireEvent.click(screen.getByRole('button', { name: 'Void entry', exact: true }));
    expect(reason).toBeDisabled();
    const dialog = screen.getByRole('dialog');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'Cancel', exact: true })).toBeDisabled();
    await act(async () => fail(new Error('Entry changed. Refresh before retrying.')));
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Entry changed');
    await waitFor(() => expect(alert).toHaveFocus());
    expect(reason).toHaveValue('Wrong amount');
    expect(reason).not.toHaveAttribute('aria-invalid', 'true');
    expect(ledgerService.voidTransaction).toHaveBeenCalledWith('sample-entry', 'Wrong amount', '2026-12-03T08:00:00Z');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel', exact: true }));
    await waitFor(() => expect(view).toHaveFocus());
  });
  it('acknowledges a confirmed void and returns focus to the stable Entries heading', async () => {
    await ready();
    vi.mocked(ledgerService.voidTransaction).mockResolvedValue(false);
    const action = within(screen.getByRole('list', { name: 'Transaction records' })).getByRole('button', { name: /View receipt for Courier delivery/ });
    action.focus(); fireEvent.click(action);
    fireEvent.click(screen.getByRole('button', { name: 'Void entry', exact: true }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Reason for voiding' }), { target: { value: 'Duplicate' } });
    fireEvent.click(screen.getByRole('button', { name: 'Void entry', exact: true }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('status')).toHaveTextContent('Entry voided. It remains in history.');
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Transactions', exact: true })).toHaveFocus());
  });
});

describe('Minimal transaction register', () => {
  it('keeps advanced filters collapsed until requested and opens receipts by clicking the row', async () => {
    await ready();
    const toggle = screen.getByRole('button', { name: 'Filters' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('combobox', { name: 'Filter by type' })).toBeVisible();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    const row = within(screen.getByRole('list', { name: 'Transaction records' })).getByRole('button', { name: /View receipt for Courier delivery/ });
    expect(row).toHaveTextContent('Supplies');
    expect(row).not.toHaveTextContent('Counter cash');
    fireEvent.click(row);
    expect(screen.getByRole('dialog', { name: 'Entry receipt' })).toHaveTextContent('Counter cash');
  });
});

 it('passes account selection to reads and exports', async () => {
   vi.mocked(ledgerService.getPaymentAccounts).mockResolvedValue([{ id: 'cash', name: 'Till', is_active: true }] as never);
   await ready();
   fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
   await waitFor(() => expect(ledgerService.getPaymentAccounts).toHaveBeenCalled());
   fireEvent.click(screen.getByRole('combobox', { name: 'Filter by account' }));
   fireEvent.click(await screen.findByRole('option', { name: 'Till' }));
   await waitFor(() => expect(ledgerService.getFilteredTransactions).toHaveBeenLastCalledWith(expect.objectContaining({accountId:'cash'})));
   fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
   await waitFor(() => expect(ledgerService.getAllFilteredTransactions).toHaveBeenLastCalledWith(expect.objectContaining({accountId:'cash'}), { requireCloudSource: true }));
 });

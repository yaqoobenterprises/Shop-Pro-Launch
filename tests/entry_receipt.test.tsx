import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { TransactionDetailModal } from '../src/components/common/TransactionDetailModal';
import { Modal } from '../src/components/common/Modal';
import type { Transaction } from '../src/types/ledger';

const entry: Transaction = {
  id: 'entry-1', type: 'withdrawal', amount_paisa: Number.MAX_SAFE_INTEGER,
  category_id: null, account_id: 'account', business_date: '2026-12-03',
  device_entry_time: '', raw_text: 'Owner drawing', status: 'active',
  idempotency_key: 'posting-key', created_by: 'owner', created_by_name: '',
  created_at: '', updated_at: '',
};
const show = (patch: Partial<Transaction> = {}, canManage = false) => render(<TransactionDetailModal
  transaction={{ ...entry, ...patch }} isOpen onClose={vi.fn()} canManage={canManage}
  onEdit={vi.fn()} onVoid={vi.fn()} onRestore={vi.fn()} />);
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('entry receipt financial meaning and recovery', () => {
  it('returns keyboard focus to the entry that opened the receipt', async () => {
    function Journey() {
      const [open, setOpen] = useState(false);
      return <><button onClick={() => setOpen(true)}>Open sample entry</button>
        <TransactionDetailModal transaction={entry} isOpen={open} onClose={() => setOpen(false)} /></>;
    }
    render(<Journey />);
    const opener = screen.getByRole('button', { name: 'Open sample entry' });
    opener.focus();
    fireEvent.click(opener);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(opener).toHaveFocus());
  });
  it('keeps focus in the edit dialog when it replaces a receipt', async () => {
    function Journey() {
      const [open, setOpen] = useState(false);
      const [editing, setEditing] = useState(false);
      return <><button onClick={() => setOpen(true)}>Open sample entry</button>
        <TransactionDetailModal transaction={entry} isOpen={open} onClose={() => setOpen(false)}
          canManage onEdit={() => setEditing(true)} />
        <Modal isOpen={editing} onClose={() => setEditing(false)} title="Edit sample entry">
          <label>Amount<input /></label>
        </Modal></>;
    }
    render(<Journey />);
    const opener = screen.getByRole('button', { name: 'Open sample entry' });
    opener.focus();
    fireEvent.click(opener);
    fireEvent.click(screen.getByRole('button', { name: 'Edit', exact: true }));
    await screen.findByRole('dialog', { name: 'Edit sample entry' });
    // Radix schedules the old layer's close autofocus after unmount.
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(screen.getByRole('textbox', { name: 'Amount' })).toHaveFocus();
  });
  it.each([
    ['income', undefined, 'Rs 90,071,992,547,409.91'],
    ['expense', undefined, '−Rs 90,071,992,547,409.91'],
    ['withdrawal', undefined, '−Rs 90,071,992,547,409.91'],
    ['capital_in', undefined, 'Rs 90,071,992,547,409.91'],
    ['adjustment', 'out', '−Rs 90,071,992,547,409.91'],
    ['adjustment', 'in', 'Rs 90,071,992,547,409.91'],
  ] as const)('agrees between screen and paper for %s / %s', (type, adjustment_dir, amount) => {
    show({ type, adjustment_dir });
    expect(screen.getByRole('dialog').querySelector('.sp-receipt-amount')).toHaveTextContent(amount);
    expect(document.querySelector('.transaction-receipt-print')).toHaveTextContent(amount);
  });

  it('does not invent an account, staff identity or timestamp for missing legacy fields', () => {
    show({ device_entry_time: 'invalid' });
    const dialog = within(screen.getByRole('dialog').querySelector('.sp-receipt-details') as HTMLElement);
    expect(dialog.getByText('Account name unavailable')).toBeTruthy();
    expect(dialog.getAllByText('Not recorded')).toHaveLength(2);
    expect(dialog.queryByText('Cash In Hand')).toBeNull();
    expect(dialog.queryByText('Staff Member')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });

  it('identifies adjustment direction and retains void controls/history', () => {
    show({ type: 'adjustment', adjustment_dir: 'out', status: 'voided', void_reason: 'Duplicate record' }, true);
    expect(screen.getAllByText('Balance adjustment · Decrease').length).toBeGreaterThan(0);
    expect(screen.getByRole('note')).toHaveTextContent('Duplicate record');
    expect(screen.getByRole('button', { name: 'Restore' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Void entry' })).toBeNull();
  });

  it('acknowledges copying only after clipboard completion and handles denial', async () => {
    let complete: () => void;
    const writeText = vi.fn().mockImplementationOnce(() => new Promise<void>(resolve => { complete = resolve; }))
      .mockRejectedValueOnce(new Error('Permission denied'));
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    show();
    fireEvent.click(screen.getByText('Audit details'));
    fireEvent.click(screen.getByRole('button', { name: 'Copy entry id' }));
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(screen.getByRole('button', { name: 'Copy posting key' })).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Copy posting key' }));
    expect(writeText).toHaveBeenCalledTimes(1);
    complete!();
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Entry ID copied.'));
    expect(writeText).toHaveBeenCalledWith('entry-1');
    fireEvent.click(screen.getByRole('button', { name: 'Copy posting key' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Could not copy. Select and copy the value.'));
    expect(screen.getByText('posting-key')).toBeTruthy();
    vi.unstubAllGlobals();
  });
});

import React, { useRef, useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmationModal } from '../src/components/chat/ConfirmationModal';
import { parseMessage, SEED_CATEGORIES, type ParseResult } from '../src/parser';
import type { LedgerAccount } from '../src/types/ledger';

const accounts: LedgerAccount[] = [{ id: 'cash', organization_id: 'shop', name: 'Till', type: 'CASH',
  balance_paisa: 100000, current_balance: 1000, opening_balance: 0, is_active: true, is_default: true, created_at: '' },
{ id: 'bank', organization_id: 'shop', name: 'Shop bank', type: 'BANK', balance_paisa: 0,
  current_balance: 0, opening_balance: 0, is_active: true, is_default: false, created_at: '' }];
const entry = parseMessage('PRINT 300', [], new Date('2026-10-10T10:00:00+05:00'), SEED_CATEGORIES).entries[0];
const otherEntry = { ...entry, raw: 'PRINT 400', amountPaisa: 40000 };
const props = { result: entry, accounts, categories: SEED_CATEGORIES,
  onConfirmSingle: vi.fn().mockResolvedValue(undefined), onConfirmBatch: vi.fn().mockResolvedValue(undefined), onCancel: vi.fn() };
const select = (label: string, option: string) => {
  fireEvent.click(screen.getByRole('combobox', { name: label }));
  fireEvent.click(screen.getByRole('option', { name: option }));
};
const amount = () => screen.getByRole('textbox', { name: 'Amount' }) as HTMLInputElement;

describe('Cashbook review precision and recovery', () => {
  it('round trips the maximum exact amount through an unchanged review', async () => {
    const confirm = vi.fn().mockResolvedValue(undefined);
    render(<ConfirmationModal {...props} result={{ ...entry, amountPaisa: Number.MAX_SAFE_INTEGER }} onConfirmSingle={confirm} />);
    expect(amount().value).toBe('90071992547409.91');
    expect(document.getElementById(amount().getAttribute('aria-describedby')!)?.textContent).toBe('Rs 90,071,992,547,409.91');
    fireEvent.click(screen.getByRole('button', { name: 'Post entry' }));
    await waitFor(() => expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ amountPaisa: Number.MAX_SAFE_INTEGER }), 'cash'));
  });

  it('retains the exact amount when selecting a clarification option', async () => {
    const confirm = vi.fn().mockResolvedValue(undefined);
    const ambiguous: ParseResult = { ...entry, options: [{ label: 'Printing income', type: 'income',
      categoryId: entry.categoryId, amountPaisa: Number.MAX_SAFE_INTEGER }] };
    render(<ConfirmationModal {...props} result={ambiguous} onConfirmSingle={confirm} />);
    fireEvent.click(screen.getByRole('button', { name: /Printing income/ }));
    expect(amount().value).toBe('90071992547409.91');
    expect(document.getElementById(amount().getAttribute('aria-describedby')!)?.textContent).toBe('Rs 90,071,992,547,409.91');
    fireEvent.click(screen.getByRole('button', { name: 'Post entry' }));
    await waitFor(() => expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ amountPaisa: Number.MAX_SAFE_INTEGER }), 'cash'));
  });

  it('retains edits across refreshed account/category arrays and rejects a removed selected account', () => {
    const { rerender } = render(<ConfirmationModal {...props} />);
    fireEvent.change(amount(), { target: { value: '450.91' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Description' }), { target: { value: 'Retained details' } });
    select('Payment account', 'Shop bank · BANK');
    rerender(<ConfirmationModal {...props} accounts={accounts.map(a => ({ ...a }))} categories={SEED_CATEGORIES.map(c => ({ ...c }))} />);
    expect(amount().value).toBe('450.91');
    expect(screen.getByRole('textbox', { name: 'Description' })).toHaveValue('Retained details');
    expect(screen.getByRole('combobox', { name: 'Payment account' })).toHaveTextContent('Shop bank');
    rerender(<ConfirmationModal {...props} accounts={[accounts[0]]} />);
    expect(screen.getByRole('button', { name: 'Post entry' })).toBeDisabled();
    expect(amount().value).toBe('450.91');
  });

  it('retains and focuses a posting error through a metadata refresh', async () => {
    const confirm = vi.fn().mockRejectedValue(new Error('Posting could not be confirmed. Review before retrying.'));
    const { rerender } = render(<ConfirmationModal {...props} onConfirmSingle={confirm} />);
    fireEvent.change(amount(), { target: { value: '450.91' } });
    fireEvent.click(screen.getByRole('button', { name: 'Post entry' }));
    const alert = await screen.findByRole('alert');
    await waitFor(() => expect(document.activeElement).toBe(alert));
    rerender(<ConfirmationModal {...props} onConfirmSingle={confirm} accounts={accounts.map(a => ({ ...a }))} />);
    expect(amount().value).toBe('450.91');
    expect(screen.getByRole('alert')).toHaveTextContent('Posting could not be confirmed');
  });

  it('requires the visible account choice when accounts arrive after the review opens', () => {
    const { rerender } = render(<ConfirmationModal {...props} accounts={[]} />);
    rerender(<ConfirmationModal {...props} accounts={accounts} />);
    expect(screen.getByRole('button', { name: 'Post entry' })).toBeDisabled();
    select('Payment account', 'Till · CASH');
    expect(screen.getByRole('button', { name: 'Post entry' })).toBeEnabled();
  });

  it('locks all review fields and Escape while a single post is pending', async () => {
    let finish!: () => void;
    const confirm = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
    const cancel = vi.fn();
    render(<ConfirmationModal {...props} onConfirmSingle={confirm} onCancel={cancel} />);
    const post = screen.getByRole('button', { name: 'Post entry' });
    fireEvent.click(post); fireEvent.click(post);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(amount()).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'Payment account' })).toBeDisabled();
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-busy', 'true');
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(cancel).not.toHaveBeenCalled();
    await act(async () => finish());
  });

  it('retains only the failed batch row with its selected bank, amount and note', async () => {
    const confirmed = vi.fn();
    function Batch() {
      const [entries, setEntries] = useState([entry, otherEntry]);
      const [error, setError] = useState<string | null>(null);
      return <ConfirmationModal {...props} result={null} batchEntries={entries} batchError={error}
        onConfirmBatch={async (submitted, ids) => {
          confirmed(submitted, ids);
          setEntries([submitted[submitted.length - 1]]);
          setError('1 saved; 1 failed. Only failed entries are shown for retry.');
        }} />;
    }
    render(<Batch />);
    const amounts = screen.getAllByRole('textbox', { name: 'Amount' });
    fireEvent.change(amounts[1], { target: { value: '700.91' } });
    fireEvent.change(screen.getAllByRole('textbox', { name: 'Description' })[1], { target: { value: 'Keep this note' } });
    fireEvent.click(screen.getAllByRole('combobox', { name: 'Payment account' })[1]);
    fireEvent.click(screen.getByRole('option', { name: 'Shop bank · BANK' }));
    fireEvent.click(screen.getByRole('button', { name: 'Post all entries' }));
    await screen.findByRole('heading', { name: 'Review 1 entry' });
    expect(amount().value).toBe('700.91');
    expect(screen.getByRole('textbox', { name: 'Description' })).toHaveValue('Keep this note');
    expect(screen.getByRole('combobox', { name: 'Payment account' })).toHaveTextContent('Shop bank');
    fireEvent.click(await screen.findByRole('button', { name: 'Post entry' }));
    await waitFor(() => expect(confirmed).toHaveBeenCalledTimes(2));
    expect(confirmed.mock.calls[1][0]).toHaveLength(1);
    expect(confirmed.mock.calls[1][0][0]).toMatchObject({ amountPaisa: 70091, note: 'Keep this note' });
    expect(confirmed.mock.calls[1][1]).toEqual(['bank']);
  });

  it('locks a batch immediately even when the parent does not supply a pending flag', async () => {
    let finish!: () => void;
    const confirm = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
    render(<ConfirmationModal {...props} result={null} batchEntries={[entry, otherEntry]} onConfirmBatch={confirm} />);
    const post = screen.getByRole('button', { name: 'Post all entries' });
    fireEvent.click(post); fireEvent.click(post);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Posting…' })).toBeDisabled();
    for (const field of screen.getAllByRole('textbox', { name: 'Amount' })) expect(field).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Close batch review' })).toBeDisabled();
    await act(async () => finish());
  });

  it('blocks missing categories without falsely marking a valid amount invalid', () => {
    const { rerender } = render(<ConfirmationModal {...props} />);
    const retained = amount().value;
    rerender(<ConfirmationModal {...props} categories={[]} />);
    expect(screen.getByRole('button', { name: 'Post entry' })).toBeDisabled();
    expect(amount()).toHaveAttribute('aria-invalid', 'false');
    expect(amount().value).toBe(retained);
    rerender(<ConfirmationModal {...props} categories={SEED_CATEGORIES.filter(c => c.id !== entry.categoryId)} />);
    expect(screen.getByRole('button', { name: 'Post entry' })).toBeDisabled();
  });

  it('returns focus to the opener when a programmatic review is cancelled', async () => {
    function Review() {
      const [open, setOpen] = useState(false);
      return <><button onClick={() => setOpen(true)}>Review input</button>
        {open && <ConfirmationModal {...props} onCancel={() => setOpen(false)} />}</>;
    }
    render(<Review />);
    const opener = screen.getByRole('button', { name: 'Review input' });
    opener.focus(); fireEvent.click(opener);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it('returns to the composer input when its cleared Review button is disabled', async () => {
    function Composer() {
      const [open, setOpen] = useState(false);
      const input = useRef<HTMLInputElement>(null);
      return <><input ref={input} aria-label="Composer" />
        <button disabled={open} onClick={() => setOpen(true)}>Review input</button>
        {open && <ConfirmationModal {...props} returnFocusRef={input} onCancel={() => setOpen(false)} />}</>;
    }
    render(<Composer />);
    const opener = screen.getByRole('button', { name: 'Review input' });
    opener.focus(); fireEvent.click(opener);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Composer' })));
  });
});

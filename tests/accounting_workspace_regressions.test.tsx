import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccountForm } from '../src/accounting/ui/EntityForms';
import { JournalForm } from '../src/accounting/ui/JournalForm';
import { emptyBook } from '../src/accounting/core/chart';
import { saveAccount } from '../src/accounting/commands';
import { AccountingWorkspace } from '../src/accounting/ui/AccountingWorkspace';

afterEach(cleanup);
describe('financial form acceptance regressions', () => {
  it('preserves unposted and linked-void drafts without presenting them as new income or posting controls', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    render(
      <AccountingWorkspace
        book={emptyBook()}
        businessName="Test business"
        userName="Test owner"
        mode="local"
        onPostJournal={save}
        onReverseJournal={save}
        onSaveAccount={save}
        onSaveParty={save}
        onCreateDocument={save}
        onAllocate={save}
        onPreviewImport={vi.fn()}
        onImport={save}
        onSaveReconciliation={save}
        onSetLockDate={save}
        onSignOut={vi.fn()}
        sourceDrafts={[
          { id: 'unposted-qa', date: '2026-12-01', type: 'income', amount: 999, description: 'Unconfirmed source evidence', status: 'unposted-review' },
          {
            id: 'void-qa',
            date: '2026-12-01',
            type: 'income',
            amount: 444,
            description: 'Previously voided source evidence',
            status: 'linked-voided',
            linkedSourceId: 'voided-source-id',
          },
        ]}
      />,
    );
    expect(screen.getByText(/1 unposted source draft preserved for review/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Review preserved drafts' }));
    expect(screen.getByRole('heading', { name: 'Preserved source drafts' })).toBeInTheDocument();
    expect(screen.getByText('Unconfirmed source evidence')).toBeInTheDocument();
    expect(screen.getByText('Linked to voided source')).toBeInTheDocument();
    expect(screen.getByText('voided-source-id')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Post draft/ })).not.toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
  });
  it('renames a used cash account without silently changing its cash-flow classification', async () => {
    const book = emptyBook();
    book.journals = [
      {
        id: 'j1',
        date: '2026-12-01',
        reference: 'SYNTHETIC',
        memo: 'Test receipt',
        createdAt: '2026-12-01T00:00:00Z',
        status: 'posted',
        lines: [
          { id: 'l1', accountId: 'coa-1110', debit: 100, credit: 0 },
          { id: 'l2', accountId: 'coa-4100', debit: 0, credit: 100 },
        ],
      },
    ];
    const account = book.accounts.find((item) => item.id === 'coa-1110')!;
    const save = vi.fn(async (value) => {
      expect(() => saveAccount(book, value)).not.toThrow();
    });
    render(
      <div className="accounting-app">
        <AccountForm account={account} accounts={book.accounts} onSave={save} onClose={vi.fn()} />
      </div>,
    );
    fireEvent.change(screen.getByLabelText('Account name'), { target: { value: 'Till cash' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save account' }));
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ name: 'Till cash', cashFlowCategory: undefined })));
  });
  it('keeps keyboard focus and entry mode inside the dialog while posting is unconfirmed', async () => {
    let resolve!: () => void;
    const save = vi.fn(
      () =>
        new Promise<void>((done) => {
          resolve = done;
        }),
    );
    const close = vi.fn();
    render(
      <div className="accounting-app">
        <JournalForm accounts={emptyBook().accounts} onSave={save} onClose={close} />
      </div>,
    );
    fireEvent.change(screen.getByLabelText('Reference'), { target: { value: 'PENDING-QA' } });
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Synthetic pending acknowledgement' } });
    fireEvent.change(screen.getByLabelText('Income or other account'), { target: { value: 'coa-4100' } });
    fireEvent.change(screen.getByLabelText('Amount · PKR'), { target: { value: '0.01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Post transaction' }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Cash payment', exact: true }));
    expect(screen.getByLabelText('Deposit to')).toBeInTheDocument();
    fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
    expect(dialog.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(close).not.toHaveBeenCalled();
    resolve();
    await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
  });
});

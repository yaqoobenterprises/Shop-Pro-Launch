import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccountingWorkspace } from '../src/accounting/ui/AccountingWorkspace';
import { JournalForm } from '../src/accounting/ui/JournalForm';
import { MigrationView } from '../src/accounting/ui/MigrationView';
import { AllocationHistory } from '../src/accounting/ui/AllocationHistory';
import { emptyBook } from '../src/accounting/core/chart';
import { minorInput, money, moneyInput, referenceLabel } from '../src/accounting/ui/format';
import type { AccountingWorkspaceProps, ImportPreview } from '../src/accounting/ui/types';

afterEach(cleanup);
function workspaceProps(): AccountingWorkspaceProps {
  const save = vi.fn().mockResolvedValue(undefined);
  return {
    book: emptyBook(),
    businessName: 'Test business',
    userName: 'Test owner',
    mode: 'local',
    onPostJournal: save,
    onReverseJournal: save,
    onSaveAccount: save,
    onSaveParty: save,
    onCreateDocument: save,
    onAllocate: save,
    onPreviewImport: vi.fn(),
    onImport: save,
    onSaveReconciliation: save,
    onSetLockDate: save,
    onSignOut: vi.fn(),
  };
}
function fillReceipt() {
  fireEvent.change(screen.getByLabelText('Reference'), { target: { value: 'TEST-001' } });
  fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Test receipt' } });
  fireEvent.change(screen.getByLabelText('Income or other account'), { target: { value: 'coa-4100' } });
  fireEvent.change(screen.getByLabelText('Amount · PKR'), { target: { value: '0.29' } });
}
describe('accounting workspace', () => {
  it('uses one journal and the full Chart of Accounts name, with no duplicate Entries page', () => {
    const { container } = render(<AccountingWorkspace {...workspaceProps()} />);
    expect(screen.queryByRole('button', { name: 'Entries' })).not.toBeInTheDocument();
    expect(screen.queryByText(/imported expenses await classification review/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
    expect(container.querySelector('.ac-sidebar')).toHaveClass('ac-sidebar-open');
    fireEvent.click(screen.getByRole('button', { name: 'Chart of Accounts' }));
    expect(screen.getByRole('heading', { name: 'Chart of Accounts' })).toBeInTheDocument();
    expect(container.querySelector('.ac-sidebar')).not.toHaveClass('ac-sidebar-open');
    expect(screen.getByRole('button', { name: 'New account' })).toBeInTheDocument();
  });
  it('posts the exact amount and waits for persistence before closing', async () => {
    let resolve!: () => void;
    const onSave = vi.fn(
      () =>
        new Promise<void>((done) => {
          resolve = done;
        }),
    );
    const onClose = vi.fn();
    render(
      <div className="accounting-app">
        <JournalForm accounts={emptyBook().accounts} onSave={onSave} onClose={onClose} />
      </div>,
    );
    fillReceipt();
    fireEvent.click(screen.getByRole('button', { name: 'Post transaction' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0].lines).toEqual([
      { accountId: 'coa-1110', debit: 29, credit: 0 },
      { accountId: 'coa-4100', debit: 0, credit: 29 },
    ]);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    expect(onClose).not.toHaveBeenCalled();
    resolve();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });
  it('keeps the entered transaction and shows a persistence error for retry', async () => {
    const onSave = vi.fn().mockRejectedValue(new Error('Connection lost. Retry this same posting.'));
    const onClose = vi.fn();
    render(
      <div className="accounting-app">
        <JournalForm accounts={emptyBook().accounts} onSave={onSave} onClose={onClose} />
      </div>,
    );
    fillReceipt();
    fireEvent.click(screen.getByRole('button', { name: 'Post transaction' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Connection lost.');
    expect(screen.getByLabelText('Amount · PKR')).toHaveValue('0.29');
    expect(screen.getByLabelText('Reference')).toHaveValue('TEST-001');
    expect(onClose).not.toHaveBeenCalled();
  });
  it('reopens staged source classifications and requires validation before final import', async () => {
    const preview: ImportPreview = {
      fileName: 'test.csv',
      sourceHash: 'testhash',
      rowCount: 1,
      activeCount: 1,
      voidCount: 0,
      duplicateCount: 0,
      errors: ['Classify the source'],
      warnings: [],
      rows: [
        {
          id: 'source-home',
          date: '2026-12-01',
          type: 'expense',
          account: 'Cash',
          category: 'Home',
          description: 'Original description',
          amount: 1000,
          status: 'active',
          issue: 'Choose classification',
        },
      ],
      accountTotals: [{ name: 'Cash', amount: -1000, sourceClosing: -1000, expected: -1000, difference: 0 }],
    };
    const resolved = { ...preview, errors: [], rows: [{ ...preview.rows[0], issue: undefined, resolvedAccountId: 'coa-5950' }] };
    const onImport = vi.fn().mockResolvedValue(undefined);
    const onResolve = vi.fn().mockResolvedValue(resolved);
    render(
      <div className="accounting-app">
        <MigrationView
          book={emptyBook()}
          onPreviewImport={vi.fn()}
          onResumeImport={vi.fn().mockResolvedValue(preview)}
          onResolveImport={onResolve}
          onImport={onImport}
        />
      </div>,
    );
    expect(await screen.findByText('Original description')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Source closing · PKR' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Staged closing · PKR' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm import' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Classify source source-home'), { target: { value: 'coa-5950' } });
    await waitFor(() => expect(onResolve).toHaveBeenCalledWith(preview, 'source-home', 'coa-5950'));
    const ack = await screen.findByRole('checkbox', { name: /I have reviewed/ });
    await waitFor(() => expect(ack).not.toBeDisabled());
    fireEvent.click(ack);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm import' }));
    await waitFor(() => expect(onImport).toHaveBeenCalledWith(resolved, false));
    expect(await screen.findByText(/Import completed/)).toBeInTheDocument();
  });
  it('retains allocation history while offering a dated reversal', async () => {
    const book = emptyBook();
    book.parties = [{ id: 'customer', code: 'C001', name: 'Test customer', kind: 'customer' }];
    book.documents = [
      { id: 'invoice', partyId: 'customer', kind: 'invoice', date: '2026-12-01', reference: 'INV-001', total: 10000, journalId: 'j1', status: 'posted' },
      { id: 'receipt', partyId: 'customer', kind: 'receipt', date: '2026-12-02', reference: 'RCPT-001', total: 4000, journalId: 'j2', status: 'posted' },
    ];
    book.allocations = [{ id: 'allocation', documentId: 'invoice', paymentId: 'receipt', amount: 4000, date: '2026-12-02' }];
    const onReverse = vi.fn().mockResolvedValue(undefined);
    render(
      <div className="accounting-app">
        <AllocationHistory book={book} partyId="customer" asOf="2026-12-13" onReverse={onReverse} />
      </div>,
    );
    expect(screen.getByText('INV-001')).toBeInTheDocument();
    expect(screen.getByText('RCPT-001')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reverse allocation' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'Wrong settlement link' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reverse allocation' }));
    await waitFor(() => expect(onReverse).toHaveBeenCalledWith('allocation', expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), 'Wrong settlement link'));
  });
  it('formats display values separately from exact machine-readable decimals', () => {
    expect(minorInput('0.29')).toBe(29);
    expect(money(123456)).toBe('1,234.56');
    expect(money(-100)).toBe('(1.00)');
    expect(moneyInput(-100)).toBe('-1.00');
    expect(() => minorInput('1.001')).toThrow();
    expect(() => minorInput('-1')).toThrow();
    expect(referenceLabel('LEGACY-1234abcd-1111-4111-8111-111111111111')).toBe('MIG-1234ABCD');
    expect(referenceLabel('LEGACY-TRANSFER-1234abcd-1111-4111-8111-111111111111')).toBe('MIG-TRF-1234ABCD');
    expect(referenceLabel('INV-001')).toBe('INV-001');
  });
});

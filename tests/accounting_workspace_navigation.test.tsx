import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccountingWorkspace } from '../src/accounting/ui/AccountingWorkspace';
import { emptyBook } from '../src/accounting/core/chart';
import type { AccountingWorkspaceProps } from '../src/accounting/ui/types';

afterEach(cleanup);
function props(): AccountingWorkspaceProps {
  const save = vi.fn().mockResolvedValue(undefined);
  return { book: emptyBook(), businessName: 'Test business', userName: 'Test owner', mode: 'local', onPostJournal: save, onReverseJournal: save, onSaveAccount: save, onSaveParty: save, onCreateDocument: save, onAllocate: save, onPreviewImport: vi.fn(), onImport: save, onSaveReconciliation: save, onSetLockDate: save, onSignOut: vi.fn() };
}
describe('accounting content scroll navigation', () => {
  it('starts a new section and account ledger at the top of the actual scrolling container', () => {
    render(<AccountingWorkspace {...props()} />);
    const main = screen.getByRole('main');
    main.scrollTop = 1399;
    fireEvent.click(screen.getByRole('button', { name: 'Journal', exact: true }));
    expect(main.scrollTop).toBe(0);
    main.scrollTop = 900;
    fireEvent.click(screen.getByRole('button', { name: 'Overview', exact: true }));
    expect(main.scrollTop).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'Chart of Accounts', exact: true }));
    main.scrollTop = 700;
    fireEvent.click(screen.getByRole('button', { name: 'Cash on hand', exact: true }));
    expect(screen.getByRole('heading', { name: 'Cash on hand', exact: true })).toBeInTheDocument();
    expect(main.scrollTop).toBe(0);
    main.scrollTop = 500;
    fireEvent.click(screen.getByRole('button', { name: 'Back', exact: true }));
    expect(main.scrollTop).toBe(0);
  });
  it('resets when opening and leaving a customer ledger', () => {
    const input = props(); input.book.parties = [{ id: 'customer-qa', code: 'C001', name: 'Synthetic customer', kind: 'customer' }];
    render(<AccountingWorkspace {...input} />);
    fireEvent.click(screen.getByRole('button', { name: 'Contacts', exact: true }));
    const main = screen.getByRole('main'); main.scrollTop = 850;
    fireEvent.click(screen.getByRole('button', { name: 'Synthetic customer', exact: true }));
    expect(screen.getByRole('heading', { name: 'Synthetic customer', exact: true })).toBeInTheDocument();
    expect(main.scrollTop).toBe(0);
    main.scrollTop = 650;
    fireEvent.click(screen.getByRole('button', { name: 'Back', exact: true }));
    expect(main.scrollTop).toBe(0);
  });
  it('preserves reading position during filtering, dialog changes and book refreshes', () => {
    const input = props(); const { rerender } = render(<AccountingWorkspace {...input} />);
    fireEvent.click(screen.getByRole('button', { name: 'Chart of Accounts', exact: true }));
    const main = screen.getByRole('main'); main.scrollTop = 450;
    fireEvent.change(screen.getByLabelText('Search account name or code'), { target: { value: 'Cash' } });
    expect(main.scrollTop).toBe(450);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Cash on hand', exact: true }));
    fireEvent.change(screen.getByLabelText('Account name'), { target: { value: 'Synthetic till' } });
    expect(main.scrollTop).toBe(450);
    fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    rerender(<AccountingWorkspace {...input} book={{ ...input.book }} />);
    expect(main.scrollTop).toBe(450);
    fireEvent.click(screen.getByRole('button', { name: 'Contacts', exact: true }));
    main.scrollTop = 275;
    rerender(<AccountingWorkspace {...input} book={{ ...input.book }} />);
    expect(main.scrollTop).toBe(275);
  });
});

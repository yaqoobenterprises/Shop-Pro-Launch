import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { FinanceTradeForm } from '../src/components/finance/FinanceTradeForm';
import { financeService } from '../src/services/financeService';
import { setSecurityPrincipal } from '../src/lib/security';
import type { FinanceAccount, FinanceItem, FinanceReceipt } from '../src/types/finance';

describe('fast mixed sale entry', () => {
  let org: string;
  const items: FinanceItem[] = [
    { id: 'copy', name: 'Black & white copy', kind: 'SERVICE', unit: 'page', packQuantity: '1', priceMinor: '500', quantity: '0', lowStock: '0', active: true, version: 1 },
    { id: 'stamp', name: 'Stamp paper', kind: 'GOODS', unit: 'sheet', packQuantity: '10', priceMinor: '10000', quantity: '100', lowStock: '10', active: true, version: 1 },
  ];
  const accounts: FinanceAccount[] = [{ id: 'cash', code: '1000', name: 'Cash drawer', kind: 'ASSET', payment: true, active: true }];
  const confirmed = (id: string): FinanceReceipt => ({ id: 'receipt', organizationId: org, operationId: id, number: 'YE-2026-000123', kind: 'SALE', businessDate: '2026-12-05', totalMinor: '10500', postedAt: new Date().toISOString() });
  beforeEach(() => { org = crypto.randomUUID(); setSecurityPrincipal({ id: 'cashier', organizationId: org, role: 'CASHIER', fullName: 'Cashier' }); });
  afterEach(() => { setSecurityPrincipal(null); vi.restoreAllMocks(); });
  const open = () => render(<FinanceTradeForm org={org} kind="SALE" items={items} parties={[]} accounts={accounts} jobs={[]} onPosted={vi.fn()} />);

  it('posts a mixed paid walk-in bill in exact paisa and prevents another submission from the receipt screen', async () => {
    const post = vi.spyOn(financeService, 'post').mockImplementation(async (_org, operation) => confirmed(operation));
    open(); fireEvent.click(screen.getByRole('button', { name: 'Black & white copy' })); fireEvent.click(screen.getByRole('button', { name: 'Stamp paper' }));
    fireEvent.click(screen.getByRole('button', { name: 'Post sale' }));
    await screen.findByRole('heading', { name: 'YE-2026-000123 posted' });
    expect(post.mock.calls[0][4]).toMatchObject({ partyId: null, lines: [{ itemId: 'copy', quantity: '1', rateMinor: '500' }, { itemId: 'stamp', quantity: '1', rateMinor: '10000' }], payments: [{ accountId: 'cash', amountMinor: '10500' }] });
    expect(screen.queryByRole('button', { name: 'Post sale' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Start a new entry' }));
    expect(screen.queryAllByRole('region', { name: /Bill line/ })).toHaveLength(0); expect(post).toHaveBeenCalledTimes(1);
  });

  it('requires a named customer for credit before contacting the posting boundary', async () => {
    const post = vi.spyOn(financeService, 'post'); open();
    fireEvent.click(screen.getByRole('button', { name: 'Black & white copy' }));
    fireEvent.change(screen.getByLabelText('Customer payment'), { target: { value: 'CREDIT' } });
    fireEvent.click(screen.getByRole('button', { name: 'Post sale' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose a customer'); expect(post).not.toHaveBeenCalled();
  });

  it('preserves a selected catalog entry when a metadata refresh only returns the first page', async () => {
    const props = { org, kind: 'SALE' as const, parties: [], accounts, jobs: [], onPosted: vi.fn() };
    const view = render(<FinanceTradeForm {...props} items={items} />);
    fireEvent.click(screen.getByRole('button', { name: 'Stamp paper' }));
    view.rerender(<FinanceTradeForm {...props} items={[]} />);
    expect(screen.getByRole('region', { name: 'Bill line 1' })).toHaveTextContent('Stamp paper');
    expect(screen.getByLabelText('Quantity (sheet)')).toHaveValue('1');
  });

  it('adds a new credit customer without losing bill lines or accidentally posting the outer form', async () => {
    const create = vi.spyOn(financeService, 'saveRecord').mockResolvedValue({ id: 'new-customer', name: 'Regular customer', phone: '', customer: true, supplier: false, active: true, version: 1, terms_days: null });
    const post = vi.spyOn(financeService, 'post').mockImplementation(async (_org, operation) => confirmed(operation));
    open(); fireEvent.click(screen.getByRole('button', { name: 'Black & white copy' }));
    fireEvent.change(screen.getByLabelText('Customer payment'), { target: { value: 'CREDIT' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add customer without leaving this bill' }));
    fireEvent.change(screen.getByLabelText('New customer name'), { target: { value: 'Regular customer' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save and select' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(create).toHaveBeenCalledOnce(); expect(post).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Customer')).toHaveValue('new-customer');
    expect(screen.getByRole('region', { name: 'Bill line 1' })).toHaveTextContent('Black & white copy');
    fireEvent.click(screen.getByRole('button', { name: 'Post sale' }));
    await screen.findByRole('heading', { name: 'YE-2026-000123 posted' });
    expect(post.mock.calls[0][4]).toMatchObject({ partyId: 'new-customer', payments: [], lines: [{ itemId: 'copy', quantity: '1', rateMinor: '500' }] });
  });

  it('locks the original quantities after a lost response and retries the same operation', async () => {
    const post = vi.spyOn(financeService, 'post').mockRejectedValueOnce(new Error('Response lost')).mockImplementationOnce(async (_org, operation) => confirmed(operation));
    open(); fireEvent.click(screen.getByRole('button', { name: 'Black & white copy' }));
    fireEvent.click(screen.getByRole('button', { name: 'Post sale' }));
    await screen.findByRole('alert');
    await waitFor(() => expect(within(screen.getByRole('region', { name: 'Bill line 1' })).getByLabelText('Quantity (page)')).toBeDisabled());
    fireEvent.click(screen.getByRole('button', { name: 'Retry saved operation' }));
    await screen.findByRole('heading', { name: 'YE-2026-000123 posted' });
    expect(post.mock.calls[0][1]).toBe(post.mock.calls[1][1]); expect(post.mock.calls[0][4]).toEqual(post.mock.calls[1][4]);
  });
});

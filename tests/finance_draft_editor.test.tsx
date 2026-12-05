import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { FinanceDrafts } from '../src/components/finance/FinanceDrafts';
import { financeDraftService } from '../src/services/financeDraftService';
import { financeService, FinanceRequestError } from '../src/services/financeService';
import { setSecurityPrincipal } from '../src/lib/security';

describe('review and correction of persisted work', () => {
  let org: string;
  const payload = { businessDate: '2026-12-04', partyId: null, payments: [], lines: [{ itemId: 'typing', quantity: '2', rateMinor: '9007199254740993', discountMinor: '0', pack: false }] };
  beforeEach(() => { org = crypto.randomUUID(); setSecurityPrincipal({ id: 'owner', organizationId: org, role: 'OWNER', fullName: 'Owner' }); });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); setSecurityPrincipal(null); });
  const show = () => render(<FinanceDrafts org={org} items={[]} accounts={[]} parties={[]} jobs={[]} onPosted={vi.fn()} />);

  it('edits a rejected draft with exact money, then requires a fresh review without posting', async () => {
    const original = await financeDraftService.save(org, 'trade', 'SALE', payload);
    const post = vi.spyOn(financeService, 'post').mockRejectedValueOnce(new FinanceRequestError('Month is closed', true));
    await expect(financeDraftService.submit(org, original.id)).rejects.toThrow('Month is closed');
    show(); fireEvent.click(await screen.findByRole('button', { name: 'Edit saved entry' }));
    expect((screen.getByLabelText('Rate (PKR)') as HTMLInputElement).value).toBe('90071992547409.93');
    fireEvent.change(screen.getByLabelText('Business date'), { target: { value: '2026-12-05' } });
    fireEvent.change(screen.getByLabelText('Rate (PKR)'), { target: { value: '90071992547409.94' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes to draft' }));
    await screen.findByRole('button', { name: 'Edit saved entry' });
    const saved = (await financeDraftService.list(org))[0];
    expect(saved.id).toBe(original.id); expect(saved.payload.businessDate).toBe('2026-12-05');
    expect((saved.payload.lines as { rateMinor: string }[])[0].rateMinor).toBe('9007199254740994');
    expect(screen.getByRole('button', { name: 'Confirm / retry saved entry' })).toBeDisabled();
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('freezes an unknown outcome and permits a new identity only after server cancellation', async () => {
    const original = await financeDraftService.save(org, 'trade', 'SALE', payload);
    vi.spyOn(financeService, 'post').mockRejectedValue(new Error('Lost response'));
    await expect(financeDraftService.submit(org, original.id)).rejects.toThrow('Lost response');
    await expect(financeDraftService.copyCancelled(org, original.id)).rejects.toThrow(/Confirm cancellation/);
    show(); await screen.findByText('Awaiting confirmation');
    expect(screen.queryByRole('button', { name: 'Edit saved entry' })).not.toBeInTheDocument();
    vi.spyOn(financeService, 'cancel').mockResolvedValue({ status: 'CANCELLED' });
    fireEvent.click(screen.getByRole('checkbox')); fireEvent.click(screen.getByRole('button', { name: 'Cancel if unposted' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Create replacement draft' }));
    await screen.findByRole('button', { name: 'Save changes to draft' });
    const rows = await financeDraftService.list(org), replacement = rows.find(draft => draft.id !== original.id)!;
    expect(replacement.state).toBe('DRAFT'); expect(replacement.payload).toEqual(payload);
    expect(rows.find(draft => draft.id === original.id)?.state).toBe('DISCARDED');
  });

  it('rejects an editor save when another tab changed the same draft', async () => {
    const original = await financeDraftService.save(org, 'trade', 'SALE', payload);
    show(); fireEvent.click(await screen.findByRole('button', { name: 'Edit saved entry' }));
    await financeDraftService.save(org, 'trade', 'SALE', { ...payload, reason: 'Edited elsewhere' }, original.id, original.revision);
    fireEvent.click(screen.getByRole('button', { name: 'Save changes to draft' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/changed or was submitted/));
    expect((await financeDraftService.list(org))[0].payload.reason).toBe('Edited elsewhere');
  });
});

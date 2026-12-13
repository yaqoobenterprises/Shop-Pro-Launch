import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { usePartyCommand } from '../src/hooks/usePartyCommand';
import { PartyRequestError } from '../src/services/partyService';
const mock = vi.hoisted(() => ({ write: vi.fn(), saved: vi.fn() }));
vi.mock('../src/lib/security', () => ({ getSecurityPrincipal: () => ({ id: 'owner' }) }));
vi.mock('../src/services/partyService', async original => ({ ...await original<typeof import('../src/services/partyService')>(), partyService: { write: mock.write } }));
function Harness({ org = 'shop' }: { org?: string }) {
  const state = usePartyCommand(org, mock.saved);
  return <><button disabled={state.busy || Boolean(state.pending)} onClick={() => {
    void state.run('PAYMENT', { partyId: 'customer', amountMinor: '40000', accountId: 'cash' });
    void state.run('PAYMENT', { partyId: 'customer', amountMinor: '40000', accountId: 'cash' });
  }}>Receive</button>{state.pending && !state.busy && <button onClick={() => void state.retry()}>Retry</button>}{state.error && <p role="alert">{state.error}</p>}</>;
}
beforeEach(() => { localStorage.clear(); vi.clearAllMocks(); });
it('retains one receipt through response loss and remount, then retries its original identity only on request', async () => {
  mock.write.mockRejectedValueOnce(new Error('Connection lost')).mockResolvedValueOnce({ id: 'customer' });
  const view = render(<Harness />); fireEvent.click(screen.getByRole('button', { name: 'Receive' }));
  await screen.findByRole('button', { name: 'Retry' }); expect(mock.write).toHaveBeenCalledTimes(1);
  const original = mock.write.mock.calls[0]; view.unmount(); render(<Harness />);
  expect(mock.write).toHaveBeenCalledTimes(1); fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(mock.saved).toHaveBeenCalledOnce()); expect(mock.write.mock.calls[1]).toEqual(original);
  expect(localStorage.getItem('shop-pro:party-pending:shop:owner')).toBeNull();
});
it('keeps an uncertain receipt through revoked access and isolates it from another shop', async () => {
  mock.write.mockRejectedValueOnce(new Error('Connection lost')).mockRejectedValueOnce(new PartyRequestError('Active owner or manager access required', true));
  const view = render(<Harness />); fireEvent.click(screen.getByRole('button', { name: 'Receive' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('access required'));
  expect(localStorage.getItem('shop-pro:party-pending:shop:owner')).not.toBeNull(); view.unmount();
  render(<Harness org="other-shop" />); expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
});
it('clears a definitively rejected first request so the amount can be corrected', async () => {
  mock.write.mockRejectedValueOnce(new PartyRequestError('Choose an active payment account', true));
  render(<Harness />); fireEvent.click(screen.getByRole('button', { name: 'Receive' }));
  await screen.findByRole('alert'); expect(screen.getByRole('button', { name: 'Receive' })).not.toBeDisabled();
  expect(localStorage.getItem('shop-pro:party-pending:shop:owner')).toBeNull();
});
it('does not overwrite an unconfirmed operation saved by another already-open tab', async () => {
  render(<Harness />);
  const original = { operation: 'original-operation', action: 'PAYMENT', data: { partyId: 'other-customer', amountMinor: '90000' } };
  localStorage.setItem('shop-pro:party-pending:shop:owner', JSON.stringify(original));
  fireEvent.click(screen.getByRole('button', { name: 'Receive' })); await screen.findByRole('button', { name: 'Retry' });
  expect(mock.write).not.toHaveBeenCalled(); expect(JSON.parse(localStorage.getItem('shop-pro:party-pending:shop:owner')!)).toEqual(original);
});

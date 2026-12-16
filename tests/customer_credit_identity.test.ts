import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getSecurityPrincipal, setSecurityPrincipal } from '../src/lib/security';
import { postCustomerCredit, readCustomer, readCustomers } from '../src/services/customerCreditService';

const mocks = vi.hoisted(() => ({ session: vi.fn(), rpc: vi.fn() }));
vi.mock('../src/services/ledgerReadPolicy', () => ({ requireAuthoritativeCloudRead: mocks.session }));
vi.mock('../src/services/cashbookRpc', () => ({ cashbookRpc: mocks.rpc }));

const owner = { id: 'owner', organizationId: 'shop', role: 'OWNER' as const, fullName: 'Owner' };
const customer = { id: 'customer', kind: 'CUSTOMER', version: 1, dueMinor: '0', advanceMinor: '0', overdueMinor: '0' };
const request = { action: 'CREATE' as const, data: { name: 'Synthetic customer' } };
const receipt = { operation: 'original-id', organizationId: 'shop', customer };
beforeEach(() => {
  vi.resetAllMocks();
  setSecurityPrincipal(owner);
  mocks.session.mockResolvedValue(undefined);
  mocks.rpc.mockResolvedValue({ data: receipt, error: null });
});

describe('customer credit dispatch identity', () => {
  const transitions = [
    ['sign-out', () => setSecurityPrincipal(null)],
    ['different user', () => setSecurityPrincipal({ ...owner, id: 'another-owner' })],
    ['different shop', () => setSecurityPrincipal({ ...owner, organizationId: 'another-shop' })],
    ['role change', () => setSecurityPrincipal({ ...owner, role: 'CASHIER' })],
    ['sign-out and re-entry', () => { setSecurityPrincipal(null); setSecurityPrincipal(owner); }],
  ] as const;
  for (const [name, transition] of transitions) {
    it.each([
      ['list', () => readCustomers()],
      ['statement', () => readCustomer('customer')],
      ['posting', () => postCustomerCredit('original-id', request)],
    ] as const)(`does not dispatch %s after ${name} during session verification`, async (_name, load) => {
      let release!: () => void;
      mocks.session.mockImplementation(() => new Promise<void>(resolve => { release = resolve; }));
      const pending = load();
      transition();
      release();
      await expect(pending).rejects.toThrow(/workspace changed/i);
      expect(mocks.rpc).not.toHaveBeenCalled();
    });
  }

  it('rejects a pre-dispatch failure as certain without submitting', async () => {
    mocks.session.mockImplementation(async () => { setSecurityPrincipal(null); });
    await expect(postCustomerCredit('original-id', request)).rejects.toMatchObject({ uncertain: false });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('keeps a post-dispatch identity change uncertain and retries the original ID', async () => {
    mocks.rpc.mockImplementationOnce(async () => {
      setSecurityPrincipal(null);
      return { data: receipt, error: null };
    });
    await expect(postCustomerCredit('original-id', request)).rejects.toMatchObject({ uncertain: true });
    setSecurityPrincipal(owner);
    await expect(postCustomerCredit('original-id', request)).resolves.toEqual(receipt);
    expect(mocks.rpc.mock.calls).toEqual(Array.from({ length: 2 }, () => [
      'customer_credit_write', { p_operation: 'original-id', p_action: 'CREATE', p_data: request.data },
    ]));
    expect(getSecurityPrincipal()?.organizationId).toBe('shop');
  });
});

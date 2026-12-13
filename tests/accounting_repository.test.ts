import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { emptyBook } from '../src/accounting/core/chart';
import { postJournal } from '../src/accounting/core/journal';
import { accountLedger } from '../src/accounting/core/reports';
import { LocalAccountingRepository, CloudAccountingRepository, type BookSnapshot } from '../src/accounting/repository';

const { rpc, getUser } = vi.hoisted(() => ({ rpc: vi.fn(), getUser: vi.fn() }));
vi.mock('../src/lib/supabase', () => ({ getSupabaseClient: () => ({ rpc, auth: { getUser } }) }));
const initial = (): BookSnapshot => ({ ...emptyBook(), bookId: 'review', revision: 0, name: 'Test business', currency: 'PKR', fiscalStartMonth: 7, reconciliations: [] });
const journal = { id: 'receipt-1', date: '2026-12-01', reference: 'R-1', memo: 'Service paid in cash', createdAt: '2026-12-01T09:00:00Z', status: 'posted' as const, lines: [
  { id: 'r1-cash', accountId: 'coa-1110', debit: 10001, credit: 0 }, { id: 'r1-income', accountId: 'coa-4100', debit: 0, credit: 10001 },
] };

beforeEach(() => { globalThis.indexedDB = new IDBFactory(); vi.clearAllMocks(); getUser.mockResolvedValue({ data: { user: { id: 'owner' } } }); });
describe('private local accounting book persistence', () => {
  it('survives a new repository instance with exact money and an audit event', async () => {
    const repository = new LocalAccountingRepository(initial); await repository.read();
    await repository.write('POST', { journal }, current => ({ ...current, ...postJournal(current, journal) }));
    const reopened = await new LocalAccountingRepository(initial).read();
    expect(reopened.revision).toBe(1); expect(reopened.localAudit).toHaveLength(1);
    expect(accountLedger(reopened, 'coa-1110').closing).toBe(10001);
  });
  it('rejects a stale tab instead of overwriting another posting', async () => {
    const first = new LocalAccountingRepository(initial), stale = new LocalAccountingRepository(initial);
    await Promise.all([first.read(), stale.read()]);
    await first.write('POST', { journal }, current => ({ ...current, ...postJournal(current, journal) }));
    await expect(stale.write('SETTINGS', {}, current => ({ ...current, name: 'Stale edit' }))).rejects.toThrow('another tab');
    expect((await stale.read()).journals).toHaveLength(1);
  });
  it('aborts failed financial validation without a partial record or revision', async () => {
    const repository = new LocalAccountingRepository(initial); await repository.read();
    await expect(repository.write('POST', {}, current => ({ ...current, ...postJournal(current, { ...journal, lines: [journal.lines[0]] }) }))).rejects.toThrow('at least two');
    const after = await repository.read(); expect(after.journals).toEqual([]); expect(after.revision).toBe(0);
  });
});
describe('cloud posting confirmation', () => {
  it('retains the exact operation ID on a lost response and confirms it before another write', async () => {
    const snapshot = { ...initial(), bookId: 'cloud-book' };
    rpc.mockImplementation(async (name: string) => name === 'accounting_bootstrap' ? { data: { bookId: 'cloud-book' } } : { data: snapshot });
    const repository = new CloudAccountingRepository('owner'); await repository.read();
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'Failed to fetch' } });
    await expect(repository.write('POST', { journal }, value => value)).rejects.toThrow('not be confirmed');
    const firstArgs = rpc.mock.calls.at(-1)![1];
    await expect(repository.write('PARTY', { party: {} }, value => value)).rejects.toThrow('previous posting');
    rpc.mockResolvedValueOnce({ data: { revision: 1 } }).mockResolvedValueOnce({ data: { ...snapshot, revision: 1, journals: [journal] } });
    const read = await repository.read(); expect(read.revision).toBe(1);
    const retry = rpc.mock.calls.findLast(call => call[0] === 'accounting_write')![1];
    expect(retry.p_operation).toBe(firstArgs.p_operation); expect(retry.p_data).toEqual(firstArgs.p_data);
  });
  it('fails closed when the signed-in owner changes', async () => {
    getUser.mockResolvedValue({ data: { user: { id: 'other-owner' } } });
    await expect(new CloudAccountingRepository('owner').read()).rejects.toThrow('session changed'); expect(rpc).not.toHaveBeenCalled();
  });
  it('recovers an uncertain operation after reload using the same owner-scoped durable intent', async () => {
    const snapshot = { ...initial(), bookId: 'cloud-book' };
    rpc.mockImplementation(async (name: string) => name === 'accounting_bootstrap' ? { data: { bookId: 'cloud-book' } } : { data: snapshot });
    const first = new CloudAccountingRepository('owner'); await first.read();
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'Connection lost' } });
    await expect(first.write('POST', { journal }, value => value)).rejects.toThrow('not be confirmed');
    const operation = rpc.mock.calls.at(-1)![1].p_operation;
    rpc.mockImplementation(async (name: string) => name === 'accounting_write' ? { data: { revision: 1 } } : { data: { ...snapshot, revision: 1, journals: [journal] } });
    const recovered = await new CloudAccountingRepository('owner').read();
    expect(recovered.journals).toHaveLength(1);
    expect(rpc.mock.calls.findLast(call => call[0] === 'accounting_write')![1].p_operation).toBe(operation);
  });
  it('routes a legacy migration through the atomic cutover endpoint', async () => {
    const snapshot = { ...initial(), bookId: 'cloud-book' };
    rpc.mockImplementation(async (name: string) => name === 'accounting_bootstrap' ? { data: { bookId: 'cloud-book' } } : name === 'accounting_migrate_legacy' ? { data: { revision: 1 } } : { data: snapshot });
    const repository = new CloudAccountingRepository('owner'); await repository.read();
    await repository.write('MIGRATE_LEGACY', { accounts: [], journals: [] }, value => value);
    const migrationCall = rpc.mock.calls.find(call => call[0] === 'accounting_migrate_legacy');
    expect(migrationCall).toBeDefined(); expect(migrationCall![1]).not.toHaveProperty('p_action');
  });
});

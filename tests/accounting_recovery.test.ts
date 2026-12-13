import { describe, expect, it } from 'vitest';
import { emptyBook } from '../src/accounting/core/chart';
import { postJournal } from '../src/accounting/core/journal';
import { assertBook } from '../src/accounting/core/integrity';
import { reconcile } from '../src/accounting/commands';
import { prepareRestore, restoreEmptyBook } from '../src/accounting/recovery';
import type { BookSnapshot } from '../src/accounting/repository';

const book = (): BookSnapshot => ({ ...emptyBook(), bookId: 'test-book', revision: 0, name: 'Synthetic fixture business', currency: 'PKR', fiscalStartMonth: 7, reconciliations: [] });
const paid = () => ({ ...book(), ...postJournal(book(), { id: 'j1', date: '2026-12-01', reference: 'R1', memo: 'Test cash sale', status: 'posted', createdAt: '2026-12-01T09:00:00Z', lines: [
  { id: 'cash', accountId: 'coa-1110', debit: 55555, credit: 0 }, { id: 'revenue', accountId: 'coa-4100', debit: 0, credit: 55555 },
] }) });
describe('accounting recovery and statement evidence', () => {
  it('roundtrips a complete reconciled backup into an empty book without changing the target identity', async () => {
    const source = reconcile(paid(), { id: 'rec', accountId: 'coa-1110', from: '2026-12-01', to: '2026-12-02', opening: 0, closing: 55555, lineIds: ['cash'], completedAt: '2026-12-02T18:00:00Z' });
    const prepared = await prepareRestore(JSON.stringify({ format: 'shop-pro-accounting-backup-v1', book: source }));
    const restored = restoreEmptyBook({ ...book(), bookId: 'target-book' }, prepared.source);
    expect(restored.bookId).toBe('target-book'); expect(restored.reconciliations).toEqual(source.reconciliations);
    expect(restored.journals).toEqual(source.journals); expect(() => assertBook(restored)).not.toThrow();
    await expect(prepareRestore(JSON.stringify({ format: 'other', book: source }))).rejects.toThrow('supported');
  });
  it('refuses a backup with altered amounts and a restore over existing history', async () => {
    const source = paid(); const damaged = structuredClone(source); damaged.journals[0].lines[0].debit++;
    await expect(prepareRestore(JSON.stringify({ format: 'shop-pro-accounting-backup-v1', book: damaged }))).rejects.toThrow('balance');
    expect(() => restoreEmptyBook(source, source)).toThrow('empty book');
  });
  it('does not let a fictitious statement opening create a false reconciliation', () => {
    expect(() => reconcile(paid(), { id: 'rec', accountId: 'coa-1110', from: '2026-12-01', to: '2026-12-02', opening: 50000, closing: 105555, lineIds: ['cash'], completedAt: '2026-12-02T18:00:00Z' })).toThrow('recorded opening');
  });
  it('allows a zero-movement statement when recorded opening and closing agree', () => {
    const source = paid();
    const result = reconcile(source, { id: 'quiet', accountId: 'coa-1110', from: '2026-12-02', to: '2026-12-03', opening: 55555, closing: 55555, lineIds: [], completedAt: '2026-12-03T18:00:00Z' });
    expect(result.reconciliations).toHaveLength(1);
  });
});

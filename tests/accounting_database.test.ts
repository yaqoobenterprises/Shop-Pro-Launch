// @vitest-environment node
import { afterEach, beforeEach, expect, it } from 'vitest';
import { accountingDatabase, accountingChart, cashJournal, ACCOUNTING_OTHER, ACCOUNTING_OWNER, ACCOUNTING_SESSION } from './fixtures/accountingDatabase';

let f: Awaited<ReturnType<typeof accountingDatabase>>;
beforeEach(async () => { f = await accountingDatabase(); });
afterEach(async () => { await f?.close(); });

it('bootstraps a single owner book, seeds its chart atomically and posts an exact balanced journal', async () => {
  const same = await f.rpc('accounting_bootstrap', ['Ignored second name', 'PKR', 7, '[]']);
  expect(same.bookId).toBe(f.bookId);
  await f.write('POST', { journal: cashJournal() });
  const book = await f.read();
  expect(book.accounts).toHaveLength(accountingChart.length);
  expect(book.journals[0].lines[0].debit).toBe(10000);
  expect(book.counts).toMatchObject({ journals: 1, lines: 2 });
  expect((await f.admin('SELECT sum(debit-credit)::text n FROM accounting_lines'))[0].n).toBe('0');
});

it('rejects unbalanced, unsafe, fractional, missing-line and inactive-account postings without partial data', async () => {
  const bad = cashJournal(); bad.lines[1].credit = 9999;
  await expect(f.write('POST', { journal: bad })).rejects.toThrow(/balanced/);
  for (const amount of [1.1, -1, 9007199254740992]) await expect(f.write('POST', { journal: cashJournal('bad', amount) })).rejects.toThrow();
  await expect(f.write('POST', { journal: { ...cashJournal(), lines: [] } })).rejects.toThrow(/balanced/);
  await f.write('ACCOUNT', { account: { ...accountingChart[1], active: false } });
  await expect(f.write('POST', { journal: cashJournal() })).rejects.toThrow(/active/);
  expect((await f.read()).journals).toHaveLength(0);
});

it('makes retry idempotent, rejects changed intent and stale revisions, and checks ownership before retry', async () => {
  const operation = crypto.randomUUID(), payload = { journal: cashJournal() };
  const saved = await f.write('POST', payload, operation, 0);
  expect(await f.write('POST', payload, operation, 0)).toEqual(saved);
  await expect(f.write('POST', { journal: cashJournal('other') }, operation, 0)).rejects.toThrow(/different details/);
  await expect(f.write('POST', { journal: cashJournal('other') }, crypto.randomUUID(), 0)).rejects.toThrow(/changed/);
  await f.identity(ACCOUNTING_OTHER);
  await expect(f.write('POST', payload, operation, 0)).rejects.toThrow(/owner/);
  await expect(f.read()).rejects.toThrow(/owner/);
});

it('preserves journal history, reverses once, prevents line injection and enforces period locks', async () => {
  await f.write('POST', { journal: cashJournal() });
  await expect(f.admin("UPDATE accounting_lines SET debit=1 WHERE id='journal-1-cash'")).rejects.toThrow(/immutable/);
  await expect(f.admin("DELETE FROM accounting_journals WHERE id='journal-1'")).rejects.toThrow(/immutable/);
  await expect(f.admin("INSERT INTO accounting_lines(book_id,id,journal_id,position,account_id,debit,credit) VALUES($1,'injected','journal-1',2,'cash',1,0)", [f.bookId])).rejects.toThrow(/additional lines/);
  await f.write('LOCK', { through: '2026-12-01' });
  await expect(f.write('POST', { journal: cashJournal('locked') })).rejects.toThrow(/locked/);
  await expect(f.write('REVERSE', { journalId: 'journal-1', date: '2026-12-01', reason: 'Wrong amount' })).rejects.toThrow(/unlocked/);
  await f.write('REVERSE', { journalId: 'journal-1', date: '2026-12-02', reason: 'Wrong amount' });
  await expect(f.write('REVERSE', { journalId: 'journal-1', date: '2026-12-03', reason: 'Wrong amount' })).rejects.toThrow(/unreversed/);
  expect((await f.read()).journals).toHaveLength(2);
  expect((await f.admin("SELECT sum(debit-credit)::text n FROM accounting_lines WHERE account_id='cash'"))[0].n).toBe('0');
});

async function customer() {
  await f.write('PARTY', { party: { id: 'customer', code: 'C001', name: 'Test customer', kind: 'customer' } });
}
function creditDocument(id: string, kind: 'invoice' | 'receipt', total: number, date = '2026-12-01') {
  const invoice = kind === 'invoice';
  return { journal: { ...cashJournal(id, total, date), lines: [
    { id: `${id}-control`, accountId: 'receivable', partyId: 'customer', documentId: `${id}-doc`, debit: invoice ? total : 0, credit: invoice ? 0 : total },
    { id: `${id}-other`, accountId: invoice ? 'income' : 'cash', debit: invoice ? 0 : total, credit: invoice ? total : 0 },
  ] }, documents: [{ id: `${id}-doc`, partyId: 'customer', kind, date, reference: id, total, journalId: id, status: 'posted' }] };
}

it('keeps subsidiary documents equal to their control posting and settles partial receipts without over-allocation', async () => {
  await customer();
  await f.write('POST', creditDocument('invoice', 'invoice', 10000));
  await f.write('POST', creditDocument('receipt', 'receipt', 4000, '2026-12-02'));
  await f.write('ALLOCATE', { allocation: { id: 'allocation', documentId: 'invoice-doc', paymentId: 'receipt-doc', amount: 4000, date: '2026-12-02' } });
  await expect(f.write('ALLOCATE', { allocation: { id: 'excess', documentId: 'invoice-doc', paymentId: 'receipt-doc', amount: 1, date: '2026-12-02' } })).rejects.toThrow(/exceeds/);
  const book = await f.read();
  expect(book.documents).toHaveLength(2); expect(book.allocations).toHaveLength(1);
  expect((await f.admin("SELECT sum(debit-credit)::text n FROM accounting_lines WHERE account_id='receivable'"))[0].n).toBe('6000');
  await expect(f.write('REVERSE', { journalId: 'invoice', date: '2026-12-03', reason: 'Correction' })).rejects.toThrow(/settled/);
});

it('blocks undocumented control-account entries, mismatched source totals and cross-party allocation', async () => {
  await customer();
  const missing = cashJournal(); missing.lines[0].accountId = 'receivable';
  await expect(f.write('POST', { journal: missing })).rejects.toThrow(/matching party/);
  const mismatch = creditDocument('bad-total', 'invoice', 10000); mismatch.documents[0].total = 9999;
  await expect(f.write('POST', mismatch)).rejects.toThrow(/totals/);
  const phantom = creditDocument('phantom', 'receipt', 10000); phantom.journal.lines[1].accountId = 'expense';
  await expect(f.write('POST', phantom)).rejects.toThrow(/cash movement/);
  expect((await f.read()).journals).toHaveLength(0);
});

it('corrects allocations without erasing history and prevents a backdated replacement from over-settling', async () => {
  await customer();
  await f.write('POST', creditDocument('invoice', 'invoice', 10000));
  await f.write('POST', creditDocument('receipt', 'receipt', 10000));
  await f.write('ALLOCATE', { allocation: { id: 'allocation', documentId: 'invoice-doc', paymentId: 'receipt-doc', amount: 10000, date: '2026-12-01' } });
  await expect(f.write('UNALLOCATE', { allocationId: 'allocation', date: '2026-11-30', reason: 'Incorrect settlement' })).rejects.toThrow();
  await f.write('UNALLOCATE', { allocationId: 'allocation', date: '2026-12-03', reason: 'Incorrect settlement' });
  expect((await f.read()).allocations[0]).toMatchObject({ amount: 10000, voidedDate: '2026-12-03', voidReason: 'Incorrect settlement' });
  await expect(f.write('ALLOCATE', { allocation: { id: 'replacement', documentId: 'invoice-doc', paymentId: 'receipt-doc', amount: 10000, date: '2026-12-02' } })).rejects.toThrow(/historical settlement/);
  await expect(f.write('REVERSE', { journalId: 'invoice', date: '2026-12-02', reason: 'Incorrect invoice' })).rejects.toThrow(/allocation corrections/);
  await f.write('REVERSE', { journalId: 'invoice', date: '2026-12-03', reason: 'Incorrect invoice' });
  expect((await f.read()).documents.find((d: any) => d.id === 'invoice-doc')).toMatchObject({ status: 'void', voidedDate: '2026-12-03' });
  await expect(f.write('UNALLOCATE', { allocationId: 'allocation', date: '2026-12-04', reason: 'Second cancellation' })).rejects.toThrow(/active allocation/);
});

it('imports all rows and void history atomically, archives provenance and rejects changed source identities', async () => {
  const active = cashJournal('source-1'), voided = { ...cashJournal('source-void'), status: 'void' };
  await f.write('IMPORT', { accounts: accountingChart, journals: [active, voided], archive: { fileName: 'synthetic.csv', sha256: 'a'.repeat(64), rows: [{ ID: 'source-1' }, { ID: 'source-void', Status: 'void' }] } });
  const book = await f.read();
  expect(book.journals).toHaveLength(2); expect(book.importArchives[0].rows).toHaveLength(2);
  expect(book.counts.archiveRows).toBe(2);
  await expect(f.write('IMPORT', { journals: [{ ...cashJournal('new'), sourceId: 'same' }, { ...cashJournal('another'), sourceId: 'same' }] })).rejects.toThrow(/unique/);
  expect((await f.read()).journals).toHaveLength(2);
});

it('finalizes only zero-difference statements, prevents reuse and protects cleared history', async () => {
  await f.write('POST', { journal: cashJournal() });
  const statement = { id: 'reconciliation', accountId: 'cash', fromDate: '2026-12-01', toDate: '2026-12-02', statementOpening: 0, statementClosing: 10000, lineIds: ['journal-1-cash'] };
  await expect(f.write('RECONCILE', { ...statement, statementClosing: 9999 })).rejects.toThrow(/difference/);
  await f.write('RECONCILE', statement);
  expect((await f.read()).reconciliations[0].lineIds).toEqual(['journal-1-cash']);
  await expect(f.write('RECONCILE', { ...statement, id: 'reuse', fromDate: '2026-12-03', toDate: '2026-12-04', statementOpening: 10000, statementClosing: 20000 })).rejects.toThrow(/already reconciled/);
  await expect(f.write('REVERSE', { journalId: 'journal-1', date: '2026-12-03', reason: 'Correction' })).rejects.toThrow(/reconciled/);
});

it('denies anonymous/table/helper access, revoked sessions and enrolled MFA at aal1', async () => {
  const protectedTables = await f.admin("SELECT tablename,rowsecurity FROM pg_tables WHERE schemaname='public' AND tablename LIKE 'accounting_%'");
  expect(protectedTables).toHaveLength(12); expect(protectedTables.every(row => row.rowsecurity)).toBe(true);
  const publicFunctions = await f.admin("SELECT p.proname,p.prosecdef,has_function_privilege('anon',p.oid,'EXECUTE') anonymous FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname LIKE 'accounting_%'");
  expect(publicFunctions).toHaveLength(3); expect(publicFunctions.every(row => !row.prosecdef && !row.anonymous)).toBe(true);
  await expect(f.db.query('SELECT * FROM accounting_journals')).rejects.toThrow(/permission denied/);
  await expect(f.db.query("SELECT private.accounting_amount('100')")).rejects.toThrow(/permission denied/);
  await f.admin("INSERT INTO auth.mfa_factors(user_id,status) VALUES($1,'verified')", [ACCOUNTING_OWNER]);
  await f.identity(ACCOUNTING_OWNER, 'aal1'); await expect(f.read()).rejects.toThrow(/multi-factor/);
  await f.identity(); await f.admin('DELETE FROM auth.sessions WHERE id=$1', [ACCOUNTING_SESSION]);
  await expect(f.read()).rejects.toThrow(/live authenticated/);
  await f.db.exec('RESET ROLE; SET ROLE anon'); await expect(f.read()).rejects.toThrow(/permission denied/);
});

it('retains historical document status at its reversal date and validates owner metadata', async () => {
  await customer();
  await f.write('POST', creditDocument('invoice', 'invoice', 10000));
  await f.write('REVERSE', { journalId: 'invoice', date: '2026-12-03', reason: 'Incorrect invoice' });
  expect((await f.read()).documents[0]).toMatchObject({ status: 'void', voidedDate: '2026-12-03' });
  await f.write('SETTINGS', { name: 'Test business updated' });
  const snapshot = await f.read();
  expect(snapshot.name).toBe('Test business updated');
  expect(snapshot.auditEvents.map((event: any) => event.action)).toEqual(['BOOTSTRAP', 'PARTY', 'POST', 'REVERSE', 'SETTINGS']);
  expect(snapshot.auditEvents.at(-1)).toMatchObject({ action: 'SETTINGS', revision: snapshot.revision });
  expect(snapshot.auditEvents.every((event: any) => typeof event.id === 'string' && Number.isFinite(Date.parse(event.date)) && !('intent' in event) && !('detail' in event))).toBe(true);
  await expect(f.write('SETTINGS', { name: '' })).rejects.toThrow();
});

it('supports quiet statement periods and requires a documented initial opening balance', async () => {
  await f.write('POST', { journal: cashJournal() });
  const statement = { id: 'quiet', accountId: 'cash', fromDate: '2026-12-02', toDate: '2026-12-03', statementOpening: 10000, statementClosing: 10000, lineIds: [] };
  await expect(f.write('RECONCILE', { ...statement, statementOpening: 9999, statementClosing: 9999 })).rejects.toThrow(/opening/);
  await f.write('RECONCILE', statement);
  expect((await f.read()).reconciliations[0].lineIds).toEqual([]);
  await expect(f.write('REVERSE', { journalId: 'journal-1', date: '2026-12-04', reason: 'Changed opening' })).rejects.toThrow(/opening balance/);
});

it('enforces unique account codes, immutable used classifications and same-type group parents', async () => {
  await expect(f.write('ACCOUNT', { account: { ...accountingChart[1], id: 'duplicate' } })).rejects.toThrow(/unique/);
  await expect(f.write('ACCOUNT', { account: { ...accountingChart[1], parentId: 'income' } })).rejects.toThrow(/parents/);
  await f.write('POST', { journal: cashJournal() });
  await expect(f.write('ACCOUNT', { account: { ...accountingChart[1], cash: false } })).rejects.toThrow(/classification/);
  await expect(f.write('DELETE_ACCOUNT', { accountId: 'cash' })).rejects.toThrow(/unused/);
  await f.write('ACCOUNT', { account: { id: 'temporary', code: '1190', name: 'Temporary account', type: 'asset', posting: true, active: true, cash: false } });
  await f.write('DELETE_ACCOUNT', { accountId: 'temporary' });
  expect((await f.read()).accounts.some((a: any) => a.id === 'temporary')).toBe(false);
});

it('preserves an approved expense classification with a visible review flag through import and reads', async () => {
  const home = { id: 'home-review', code: '5950', name: 'Home expenses — review pending', type: 'expense', posting: true, active: true, cash: false, reviewRequired: true, cashFlowCategory: 'operating' };
  await f.write('ACCOUNT', { account: home });
  await f.write('IMPORT', { accounts: [home, { ...accountingChart[1], reviewRequired: false }], journals: [] });
  const snapshot = await f.read();
  expect(snapshot.accounts.find((a: any) => a.id === home.id)).toEqual(home);
  expect(snapshot.accounts.find((a: any) => a.id === 'cash')).not.toHaveProperty('reviewRequired');
});

it('returns a complete ledger above REST row caps with explicit row counts', async () => {
  const journals = Array.from({ length: 505 }, (_, n) => cashJournal(`batch-${n}`, 1));
  await f.write('IMPORT', { journals });
  const book = await f.read();
  expect(book.journals).toHaveLength(505);
  expect(book.counts).toMatchObject({ journals: 505, lines: 1010 });
  expect(book.journals.reduce((sum: number, j: any) => sum + j.lines.length, 0)).toBe(1010);
});

it('restores a full backup into an empty owner book with reversal, allocations, provenance and reconciliations intact', async () => {
  await customer();
  await f.write('POST', creditDocument('invoice', 'invoice', 10000));
  await f.write('POST', creditDocument('receipt', 'receipt', 4000, '2026-12-02'));
  await f.write('ALLOCATE', { allocation: { id: 'allocation', documentId: 'invoice-doc', paymentId: 'receipt-doc', amount: 4000, date: '2026-12-02' } });
  await f.write('UNALLOCATE', { allocationId: 'allocation', date: '2026-12-03', reason: 'Correct settlement selection' });
  await f.write('ALLOCATE', { allocation: { id: 'replacement', documentId: 'invoice-doc', paymentId: 'receipt-doc', amount: 4000, date: '2026-12-03' } });
  await f.write('POST', creditDocument('cancelled', 'invoice', 5000));
  await f.write('REVERSE', { journalId: 'cancelled', date: '2026-12-03', reason: 'Incorrect invoice' });
  await f.write('POST', { journal: cashJournal() });
  await f.write('RECONCILE', { id: 'reconciliation', accountId: 'cash', fromDate: '2026-12-01', toDate: '2026-12-02', statementOpening: 0, statementClosing: 14000, lineIds: ['receipt-other', 'journal-1-cash'] });
  await f.write('IMPORT', { journals: [], archive: { fileName: 'synthetic.csv', sha256: 'b'.repeat(64), rows: [{ ID: 'source-1' }] } });
  await f.write('LOCK', { through: '2026-12-02' });
  const backup = await f.read();
  await f.identity(ACCOUNTING_OTHER);
  const other = await f.rpc('accounting_bootstrap', ['Recovery target', 'PKR', 7, JSON.stringify(accountingChart)]);
  const damaged = structuredClone(backup); damaged.journals[0].lines[0].debit += 1;
  const restore = (book: unknown, revision = 0) => f.rpc('accounting_write', [other.bookId, crypto.randomUUID(), revision, 'RESTORE', JSON.stringify({ book })]);
  await expect(restore(damaged)).rejects.toThrow();
  expect((await f.rpc('accounting_read', [other.bookId])).journals).toHaveLength(0);
  const restored = await restore(backup);
  const recovered = await f.rpc('accounting_read', [other.bookId]);
  for (const field of ['accounts', 'journals', 'parties', 'documents', 'allocations', 'importArchives', 'reconciliations', 'counts', 'lockDate']) expect(recovered[field]).toEqual(backup[field]);
  expect(recovered.bookId).not.toBe(backup.bookId);
  await expect(restore(backup, restored.revision)).rejects.toThrow(/empty book/);
  expect((await f.admin("SELECT count(*)::int n FROM accounting_operations WHERE book_id=$1 AND intent->>'action'='RESTORE'", [other.bookId]))[0].n).toBe(1);
});

// @vitest-environment node
import { afterEach, expect, it } from 'vitest';
import { accountingDatabase, cashJournal, ACCOUNTING_OTHER } from './fixtures/accountingDatabase';

let f: Awaited<ReturnType<typeof accountingDatabase>> | undefined;
afterEach(async () => { await f?.close(); f = undefined; });

// PGlite uses newer PostgreSQL event-role semantics than deployed PostgreSQL17.
// This fixture-only queue table schedules the SAME validator under authenticated,
// reproducing the permission context PostgreSQL17 uses at COMMIT after RPC return.
// No financial table grants are introduced, and no authentication claims are changed.
async function installCommitProbe() {
  await f!.db.exec('RESET ROLE');
  await f!.db.exec(`CREATE TABLE public.accounting_commit_probe(book_id uuid,journal_id text);
    GRANT INSERT ON public.accounting_commit_probe TO authenticated;
    CREATE CONSTRAINT TRIGGER accounting_commit_probe AFTER INSERT ON public.accounting_commit_probe
      DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.accounting_deferred_validate();`);
  await f!.db.exec('SET ROLE authenticated');
}

it('characterizes an invoker validator failing on an authenticated-queued COMMIT event', async () => {
  f = await accountingDatabase({ withDeferredPrivilegeFix: false });
  await installCommitProbe();
  await f.db.exec('BEGIN; SET LOCAL ROLE authenticated');
  expect((await f.db.query<{ role: string }>('SELECT current_user AS role')).rows[0].role).toBe('authenticated');
  await f.rpc('accounting_write', [f.bookId, crypto.randomUUID(), 0, 'POST', JSON.stringify({ journal: cashJournal() })]);
  expect((await f.db.query<{ role: string }>('SELECT current_user AS role')).rows[0].role).toBe('authenticated');
  await f.db.query('INSERT INTO public.accounting_commit_probe VALUES($1,$2)', [f.bookId, 'journal-1']);
  await expect(f.db.exec('COMMIT')).rejects.toThrow(/permission denied for table accounting_lines/);
  await f.db.exec('ROLLBACK');
  expect((await f.read()).journals).toHaveLength(0);
});

it('commits as authenticated with a private definer validator and no financial table SELECT grants', async () => {
  f = await accountingDatabase();
  await installCommitProbe();
  await f.db.exec('BEGIN; SET LOCAL ROLE authenticated');
  await f.rpc('accounting_write', [f.bookId, crypto.randomUUID(), 0, 'POST', JSON.stringify({ journal: cashJournal() })]);
  expect((await f.db.query<{ role: string }>('SELECT current_user AS role')).rows[0].role).toBe('authenticated');
  await f.db.query('INSERT INTO public.accounting_commit_probe VALUES($1,$2)', [f.bookId, 'journal-1']);
  await f.db.exec('COMMIT');
  expect((await f.read()).counts).toMatchObject({ journals: 1, lines: 2 });
  const [catalog] = await f.admin(`SELECT p.prosecdef,p.proconfig,
    has_function_privilege('authenticated',p.oid,'EXECUTE') callable,
    has_table_privilege('authenticated','public.accounting_lines','SELECT') direct_read
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='private' AND p.proname='accounting_deferred_validate'`);
  expect(catalog).toMatchObject({ prosecdef: true, callable: false, direct_read: false });
  expect(catalog.proconfig).toContain('search_path=""');
  await expect(f.db.query('SELECT private.accounting_deferred_validate()')).rejects.toThrow(/permission denied/);
});

it('keeps wrong-owner and anonymous calls denied across explicit transaction boundaries', async () => {
  f = await accountingDatabase();
  await f.identity(ACCOUNTING_OTHER);
  await f.db.exec('BEGIN; SET LOCAL ROLE authenticated');
  await expect(f.rpc('accounting_write', [f.bookId, crypto.randomUUID(), 0, 'POST', JSON.stringify({ journal: cashJournal() })])).rejects.toThrow(/owner/);
  await f.db.exec('ROLLBACK');
  await f.db.exec('RESET ROLE; BEGIN; SET LOCAL ROLE anon');
  await expect(f.rpc('accounting_write', [f.bookId, crypto.randomUUID(), 0, 'POST', JSON.stringify({ journal: cashJournal() })])).rejects.toThrow(/permission denied/);
  await f.db.exec('ROLLBACK');
});

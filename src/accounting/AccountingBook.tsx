import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccountingWorkspace } from './ui/AccountingWorkspace';
import type { AccountingWorkspaceProps } from './ui/types';
import { emptyBook } from './core/chart';
import { allocatePayment } from './core/subledgers';
import { postJournal } from './core/journal';
import { CloudAccountingRepository, LocalAccountingRepository, type AccountingAction, type BookSnapshot } from './repository';
import { deleteAccount, lockBook, newId, postDocument, prepareAllocation, prepareDocument, prepareJournal, reconcile, reverseBook, saveAccount, saveParty } from './commands';
import { importCallbacks } from './migration';
import { prepareRestore, restoreEmptyBook } from './recovery';
import { reverseAllocation } from './core/allocations';
import { preservedSourceDrafts } from './import';

function initialBook(): BookSnapshot {
  return { ...emptyBook(), bookId: 'local-review', revision: 0, name: 'My business', currency: 'PKR', fiscalStartMonth: 7, reconciliations: [] };
}
type Prepared = { action: AccountingAction; data: unknown; apply: (book: BookSnapshot) => BookSnapshot };

export function AccountingBook({ ownerId, userName, local, onSignOut }: { ownerId?: string; userName: string; local: boolean; onSignOut: () => void }) {
  const repository = useMemo(() => local ? new LocalAccountingRepository(initialBook) : new CloudAccountingRepository(ownerId!), [local, ownerId]);
  const [book, setBook] = useState<BookSnapshot>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const alive = useRef(true), working = useRef(false);
  const pending = useRef<{ signature: string; prepared: Prepared } | undefined>(undefined);
  const refresh = useCallback(async () => {
    if (working.current) throw new Error('Wait for the current posting to finish.');
    working.current = true; setError('');
    try {
      const result = await repository.read();
      if (alive.current) { setBook(result); pending.current = undefined; }
    } catch (cause) {
      if (alive.current) setError(cause instanceof Error ? cause.message : 'The books could not open.');
    } finally { working.current = false; if (alive.current) setLoading(false); }
  }, [repository]);
  useEffect(() => {
    alive.current = true; if (!working.current) void refresh();
    return () => { alive.current = false; };
  }, [refresh]);
  async function perform(signature: string, prepare: () => Prepared) {
    if (!book || working.current) throw new Error('Wait until the books are ready.');
    if (pending.current && pending.current.signature !== signature) throw new Error('Refresh the books to confirm the previous change before starting another.');
    const prepared = pending.current?.prepared || prepare();
    // Validate before persistence, using exactly the records that will be sent.
    prepared.apply(book);
    pending.current = { signature, prepared }; working.current = true; setError('');
    try {
      const updated = await repository.write(prepared.action, prepared.data, prepared.apply);
      if (alive.current) { setBook(updated); pending.current = undefined; }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'The change could not be saved.';
      if (alive.current) setError(message); throw new Error(message, { cause });
    } finally { working.current = false; }
  }
  if (!book) return <main className="accounting-auth"><section className="aa-sign-in"><h1>Open your books</h1>{loading ? <p role="status">Loading the accounting workspace…</p> : <><div className="aa-auth-error" role="alert">{error}</div><button className="aa-primary" onClick={() => void refresh()}>Retry</button><button className="aa-text-button" onClick={onSignOut}>Back to sign in</button></>}</section></main>;
  const migration = importCallbacks(book, perform, local ? 'local-review' : ownerId!, !local);
  const callbacks: AccountingWorkspaceProps = {
    book, businessName: book.name, userName, mode: local ? 'local' : 'cloud', loading: false, error,
    lockDate: book.lockedThrough, reconciliations: book.reconciliations, auditEvents: book.auditEvents || book.localAudit || [], sourceDrafts: book.sourceDrafts || preservedSourceDrafts(book), onRefresh: refresh, onSignOut,
    onPostJournal: draft => perform(JSON.stringify(['post', draft]), () => {
      const journal = prepareJournal(draft);
      return { action: 'POST', data: { journal }, apply: current => ({ ...current, ...postJournal(current, journal) }) };
    }),
    onSaveAccount: account => perform(JSON.stringify(['account', account]), () => ({ action: 'ACCOUNT', data: { account }, apply: current => ({ ...current, ...saveAccount(current, account) }) })),
    onDeleteAccount: accountId => perform(JSON.stringify(['delete-account', accountId]), () => ({ action: 'DELETE_ACCOUNT', data: { accountId }, apply: current => ({ ...current, ...deleteAccount(current, accountId) }) })),
    onSaveParty: party => perform(JSON.stringify(['party', party]), () => ({ action: 'PARTY', data: { party }, apply: current => ({ ...current, ...saveParty(current, party) }) })),
    onCreateDocument: draft => perform(JSON.stringify(['document', draft]), () => {
      const prepared = prepareDocument(book, draft);
      return { action: 'POST', data: { journal: prepared.journal, documents: [prepared.document] }, apply: current => ({ ...current, ...postDocument(current, prepared) }) };
    }),
    onAllocate: input => perform(JSON.stringify(['allocate', input]), () => {
      const allocation = prepareAllocation(input);
      return { action: 'ALLOCATE', data: { allocation }, apply: current => ({ ...current, ...allocatePayment(current, allocation) }) };
    }),
    onReverseAllocation: (allocationId, date, reason) => perform(JSON.stringify(['unallocate', allocationId, date, reason]), () => ({
      action: 'UNALLOCATE', data: { allocationId, date, reason }, apply: current => ({ ...current, ...reverseAllocation(current, allocationId, date, reason) }),
    })),
    onReverseJournal: (journalId, date, reason) => perform(JSON.stringify(['reverse', journalId, date, reason]), () => {
      const id = newId(); return { action: 'REVERSE', data: { journalId, date, reason, id }, apply: current => reverseBook(current, journalId, date, reason, id) };
    }),
    onSaveReconciliation: value => perform(JSON.stringify(['reconcile', value]), () => ({
      action: 'RECONCILE', data: { id: value.id, accountId: value.accountId, fromDate: value.from, toDate: value.to, statementOpening: value.opening, statementClosing: value.closing, lineIds: value.lineIds },
      apply: current => reconcile(current, value),
    })),
    onSetLockDate: through => perform(JSON.stringify(['lock', through]), () => ({ action: 'LOCK', data: { through }, apply: current => lockBook(current, through) })),
    onSaveBusinessName: name => perform(JSON.stringify(['name', name]), () => {
      if (!name.trim() || name.length > 120) throw new Error('Use a business name between 1 and 120 characters.');
      return { action: 'SETTINGS', data: { name: name.trim() }, apply: current => ({ ...current, name: name.trim() }) };
    }),
    onExportBackup: async () => {
      const blob = new Blob([JSON.stringify({ format: 'shop-pro-accounting-backup-v1', exportedAt: new Date().toISOString(), book }, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob), anchor = document.createElement('a');
      anchor.href = url; anchor.download = `shop-pro-accounting-${new Date().toISOString().slice(0, 10)}.backup.json`; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    onRestoreBackup: async text => {
      const prepared = await prepareRestore(text);
      await perform(JSON.stringify(['restore', prepared.hash]), () => ({ action: 'RESTORE', data: { book: prepared.source }, apply: current => restoreEmptyBook(current, prepared.source) }));
    },
    ...migration,
  };
  return <AccountingWorkspace {...callbacks} />;
}

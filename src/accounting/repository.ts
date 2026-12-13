import { getSupabaseClient } from '../lib/supabase';
import { DEFAULT_CHART } from './core/chart';
import { assertBook } from './core/integrity';
import { importReview } from './importReviewStore';
import type { BookData, SourceDraft } from './core/types';
import type { Reconciliation } from './ui/types';

export interface BookSnapshot extends BookData {
  bookId: string; revision: number; name: string; currency: string;
  fiscalStartMonth: number; lockedThrough?: string; reconciliations: Reconciliation[];
  auditEvents?: { id: string; date: string; action: string; revision?: number; operation?: string }[];
  sourceDrafts?: SourceDraft[];
  localAudit?: { id: string; date: string; action: string; revision: number }[];
}
export type AccountingAction = 'IMPORT' | 'MIGRATE_LEGACY' | 'POST' | 'ACCOUNT' | 'DELETE_ACCOUNT' | 'PARTY' | 'ALLOCATE' | 'UNALLOCATE' | 'REVERSE' | 'RECONCILE' | 'LOCK' | 'SETTINGS' | 'RESTORE';
export interface AccountingRepository {
  read(): Promise<BookSnapshot>;
  write(action: AccountingAction, data: unknown, localApply: (current: BookSnapshot) => BookSnapshot): Promise<BookSnapshot>;
}

export function assertSnapshot(value: unknown): asserts value is BookSnapshot {
  if (!value || typeof value !== 'object') throw new Error('The accounting response is incomplete.');
  const data = value as BookSnapshot;
  if (!data.bookId || !Number.isSafeInteger(data.revision) || data.revision < 0 || data.currency !== 'PKR'
    || !['accounts', 'journals', 'parties', 'documents', 'allocations'].every(key => Array.isArray(data[key as keyof BookSnapshot]))) {
    throw new Error('The accounting response could not be verified.');
  }
  assertBook(data);
}
export function normalizeReconciliation(value: Reconciliation | Record<string, unknown>): Reconciliation {
  const item = value as Record<string, unknown>;
  return { id: String(item.id), accountId: String(item.accountId), from: String(item.from ?? item.fromDate), to: String(item.to ?? item.toDate),
    opening: (item.opening ?? item.statementOpening) as number, closing: (item.closing ?? item.statementClosing) as number,
    lineIds: item.lineIds as string[], completedAt: String(item.completedAt ?? item.createdAt) };
}

export class CloudAccountingRepository implements AccountingRepository {
  private snapshot?: BookSnapshot;
  private pending?: { bookId: string; action: AccountingAction; data: unknown; operation: string; revision: number; signature: string };
  private sending = false;
  private recovered = false;
  private readonly recoveryKey: string;
  constructor(private readonly ownerId: string) {
    this.recoveryKey = `shop-pro:accounting-pending:${ownerId}`;
  }
  private async recoverPending() {
    if (this.recovered) return;
    const value = await importReview<NonNullable<CloudAccountingRepository['pending']>>(this.recoveryKey);
    if (value) {
      if (!value.bookId || !value.operation || !Number.isSafeInteger(value.revision) || typeof value.signature !== 'string') throw new Error('The pending posting recovery record is damaged. Preserve this browser session and restore the record before posting.');
      this.pending = value;
    }
    this.recovered = true;
  }
  private async clearPending() { await importReview(this.recoveryKey, { clear: true }); this.pending = undefined; }
  private async identity() {
    const { data, error } = await getSupabaseClient().auth.getUser();
    if (error || data.user?.id !== this.ownerId) throw new Error('Your session changed. Sign in again to continue.');
  }
  private async readBook(bookId: string) {
    const { data, error } = await getSupabaseClient().rpc('accounting_read', { p_book_id: bookId });
    if (error) throw new Error('Your books could not load. Check the connection and retry.');
    await this.identity(); assertSnapshot(data);
    this.snapshot = { ...data, lockDate: data.lockedThrough || undefined, reconciliations: (data.reconciliations || []).map(normalizeReconciliation) };
    return this.snapshot;
  }
  async read() {
    await this.identity();
    await this.recoverPending();
    if (this.pending) { if (!this.snapshot) await this.readBook(this.pending.bookId); return this.submitPending(); }
    if (this.snapshot) return this.readBook(this.snapshot.bookId);
    const { data, error } = await getSupabaseClient().rpc('accounting_bootstrap', { p_name: 'My business', p_currency: 'PKR', p_fiscal_start_month: 7, p_accounts: DEFAULT_CHART });
    if (error || !data?.bookId) throw new Error('The new accounting database has not been released for this account. Your existing records remain in the previous system.');
    return this.readBook(data.bookId);
  }
  async write(action: AccountingAction, data: unknown, _localApply: (current: BookSnapshot) => BookSnapshot) {
    if (!this.snapshot) throw new Error('Open your books before posting.');
    const signature = JSON.stringify({ action, data });
    if (this.pending && this.pending.signature !== signature) throw new Error('A previous posting needs confirmation. Refresh the books before submitting another change.');
    if (!this.pending) {
      const command = { bookId: this.snapshot.bookId, action, data, signature, operation: crypto.randomUUID(), revision: this.snapshot.revision };
      // Keep an owner-scoped recovery intent through a tab reload before sending.
      // It is never a confirmed journal and never stores authentication tokens.
      await importReview(this.recoveryKey, { save: command }); this.pending = command;
    }
    return this.submitPending();
  }
  private async submitPending(): Promise<BookSnapshot> {
    if (this.sending) throw new Error('A posting is already being confirmed.');
    const command = this.pending;
    if (!command || !this.snapshot) throw new Error('There is no pending accounting command.');
    this.sending = true;
    try {
      await this.identity();
      const args: Record<string, unknown> = {
        p_book_id: this.snapshot.bookId, p_operation: command.operation,
        p_expected_revision: command.revision, p_data: command.data,
      };
      if (command.action !== 'MIGRATE_LEGACY') args.p_action = command.action;
      const { data, error } = await getSupabaseClient().rpc(command.action === 'MIGRATE_LEGACY' ? 'accounting_migrate_legacy' : 'accounting_write', args);
      if (error) {
        // PostgREST server rejection is definite. Transport failures keep the exact
        // operation UUID for a safe idempotent retry, including after Refresh.
        if (error.code && !/^5\d\d$/.test(error.code)) await this.clearPending();
        throw new Error(error.code === '40001' ? 'The books changed in another window. Refresh and review your posting.' : 'The posting could not be confirmed. Refresh to check its status before retrying.');
      }
      if (!data || !Number.isSafeInteger(data.revision)) throw new Error('The server did not confirm this posting. Refresh to retry safely.');
      await this.clearPending();
      return await this.readBook(this.snapshot.bookId);
    } finally { this.sending = false; }
  }
}

const DATABASE = 'shop-pro-accounting-local-review-v1';
const KEY = 'local-review';
async function localDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('books');
    request.onerror = () => reject(new Error('Browser storage could not open. Your book was not changed.'));
    request.onsuccess = () => resolve(request.result);
  });
}
export class LocalAccountingRepository implements AccountingRepository {
  private revision?: number;
  constructor(private readonly initial: () => BookSnapshot) {}
  private async transact(apply?: (current: BookSnapshot) => BookSnapshot) {
    const database = await localDatabase();
    try {
      const result = await new Promise<BookSnapshot>((resolve, reject) => {
        const transaction = database.transaction('books', apply ? 'readwrite' : 'readonly');
        const store = transaction.objectStore('books');
        const request = store.get(KEY);
        let next: BookSnapshot;
        let failure: unknown;
        request.onsuccess = () => {
          try {
            const current = request.result || this.initial(); assertSnapshot(current);
            if (apply && this.revision !== undefined && this.revision !== current.revision) throw new Error('This book changed in another tab. Refresh before posting.');
            next = apply ? apply(current) : current;
            if (apply) store.put(next, KEY);
          } catch (error) { failure = error; transaction.abort(); }
        };
        transaction.oncomplete = () => resolve(next);
        transaction.onabort = () => reject(failure || new Error('The save did not complete. Your previous records remain intact.'));
        transaction.onerror = () => { /* onabort reports an accurate failure. */ };
      });
      this.revision = result.revision; return result;
    } finally { database.close(); }
  }
  read() { return this.transact(); }
  write(action: AccountingAction, _data: unknown, apply: (current: BookSnapshot) => BookSnapshot) {
    return this.transact(current => {
      const next = apply(current);
      return { ...next, revision: current.revision + 1, localAudit: [...(current.localAudit || []), { id: crypto.randomUUID(), date: new Date().toISOString(), action, revision: current.revision + 1 }] };
    });
  }
}

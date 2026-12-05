import type { FinanceCommand, FinancePayload, FinanceReceipt } from '../types/finance';
import { requireOrganization } from '../lib/security';
import { financeService, FinanceRequestError } from './financeService';

export interface FinanceDraft {
  id: string; organizationId: string; userId: string; command: FinanceCommand; kind: string;
  payload: FinancePayload; state: 'DRAFT' | 'SUBMITTING' | 'UNCERTAIN' | 'POSTED' | 'DISCARDED';
  revision: number; updatedAt: string; receipt?: FinanceReceipt; error?: string;
}
type Scope = { organizationId: string; userId: string };
let database: Promise<IDBDatabase> | undefined;
function openDatabase(): Promise<IDBDatabase> {
  if (!database) database = new Promise((resolve, reject) => {
    const request = indexedDB.open('shop-pro-finance-drafts', 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore('drafts', { keyPath: 'id' });
      store.createIndex('scope', ['organizationId', 'userId']);
    };
    request.onsuccess = () => { request.result.onversionchange = () => { request.result.close(); database = undefined; }; resolve(request.result); };
    request.onerror = () => { database = undefined; reject(new Error('Draft storage is unavailable. Free device storage before continuing.')); };
    request.onblocked = () => reject(new Error('Close other Shop Pro tabs to update draft storage.'));
  });
  return database;
}
function scopeFor(org: string): Scope { return { organizationId: org, userId: requireOrganization(org).id }; }
function assertScope(scope: Scope) { if (scopeFor(scope.organizationId).userId !== scope.userId) throw new Error('Sign-in changed. Reopen drafts for the current user.'); }
function owns(draft: FinanceDraft, scope: Scope) { return draft.organizationId === scope.organizationId && draft.userId === scope.userId; }
async function mutate(scope: Scope, id: string, update: (draft?: FinanceDraft) => FinanceDraft): Promise<FinanceDraft> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('drafts', 'readwrite');
    const store = transaction.objectStore('drafts');
    const request = store.get(id); let result: FinanceDraft; let failure: unknown;
    request.onsuccess = () => {
      try {
        if (request.result && !owns(request.result, scope)) throw new Error('This draft belongs to a different sign-in.');
        result = update(request.result);
        result.updatedAt = new Date().toISOString(); result.revision = (request.result?.revision || 0) + 1;
        store.put(result);
      } catch (error) { failure = error; transaction.abort(); }
    };
    transaction.oncomplete = () => { try { assertScope(scope); resolve(result); } catch (error) { reject(error); } };
    transaction.onabort = () => reject(failure || new Error('Could not save the draft. Keep this screen open and check device storage.'));
    transaction.onerror = () => { failure ||= transaction.error; };
  });
}
export const financeDraftService = {
  async list(org: string): Promise<FinanceDraft[]> {
    const scope = scopeFor(org), db = await openDatabase();
    assertScope(scope);
    const role = requireOrganization(org).role;
    return new Promise((resolve, reject) => {
      const request = db.transaction('drafts').objectStore('drafts').index('scope').getAll([scope.organizationId, scope.userId]);
      request.onsuccess = () => { try { assertScope(scope); resolve((request.result as FinanceDraft[]).filter(draft => role !== 'CASHIER' || ['SALE', 'AGENCY', 'RECEIPT', 'EXPENSE', 'STOCK_USE', 'CASH_COUNT', 'DAY_CHECK'].includes(draft.kind)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))); } catch (error) { reject(error); } };
      request.onerror = () => reject(new Error('Could not read saved drafts.'));
    });
  },
  save(org: string, command: FinanceCommand, kind: string, payload: FinancePayload, id: string = crypto.randomUUID(), revision?: number) {
    const scope = scopeFor(org);
    return mutate(scope, id, existing => {
      if (existing && (existing.state !== 'DRAFT' || existing.revision !== revision)) throw new Error('This draft changed or was submitted. Reopen its saved version.');
      return { id, ...scope, command, kind, payload: structuredClone(payload), state: 'DRAFT', revision: 0, updatedAt: '' };
    });
  },
  async copyCancelled(org: string, id: string) {
    const scope = scopeFor(org);
    const original = (await financeDraftService.list(org)).find(draft => draft.id === id);
    assertScope(scope);
    if (!original || original.state !== 'DISCARDED' || original.receipt) throw new Error('Confirm cancellation of the original entry before creating a replacement.');
    return financeDraftService.save(org, original.command, original.kind, original.payload);
  },
  async submit(org: string, id: string): Promise<FinanceReceipt> {
    const scope = scopeFor(org);
    let firstAttempt = false;
    const draft = await mutate(scope, id, existing => {
      if (!existing) throw new Error('Save this draft before posting.');
      if (existing.state === 'DISCARDED') throw new Error('This operation was cancelled. Start a new draft.');
      if (existing.state === 'POSTED') return existing;
      firstAttempt = existing.state === 'DRAFT';
      return { ...existing, state: 'SUBMITTING', error: undefined };
    });
    assertScope(scope);
    if (draft.receipt) return draft.receipt;
    try {
      const receipt = await financeService.post(org, id, draft.command, draft.kind, draft.payload);
      await mutate(scope, id, existing => ({ ...existing!, state: 'POSTED', receipt, error: undefined }));
      return receipt;
    } catch (error) {
      // A missing response is an unknown outcome. Preserve its identity and exact intent.
      await mutate(scope, id, existing => existing?.state === 'POSTED' || existing?.state === 'DISCARDED' ? existing : ({ ...existing!,
        state: firstAttempt && error instanceof FinanceRequestError && error.definitive ? 'DRAFT' : 'UNCERTAIN',
        error: error instanceof Error ? error.message : 'Posting outcome is unknown. Retry the saved operation.' }));
      throw error;
    }
  },
  async cancel(org: string, id: string, reason: string) {
    const scope = scopeFor(org), result = await financeService.cancel(org, id, reason);
    return mutate(scope, id, existing => {
      if (!existing) throw new Error('Draft is unavailable.');
      return result.status === 'POSTED' ? { ...existing, state: 'POSTED', receipt: result.receipt }
        : { ...existing, state: 'DISCARDED', error: undefined };
    });
  },
};

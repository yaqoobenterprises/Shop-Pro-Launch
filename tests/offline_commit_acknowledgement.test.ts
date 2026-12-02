import { afterEach, describe, expect, it, vi } from 'vitest';
import { dequeueOfflineTransaction, enqueueOfflineTransaction, type QueuedTransaction } from '../src/services/offlineQueue';
import { removeOfflineAccountOperation } from '../src/services/offlineAccountStore';

function controlledDatabase() {
  const request = { onsuccess: null as (() => void) | null, onerror: null };
  const transaction = {
    oncomplete: null as (() => void) | null,
    onabort: null as (() => void) | null,
    onerror: null,
    error: new DOMException('Storage transaction aborted', 'AbortError'),
    objectStore: () => ({ put: () => request, delete: () => request }),
  };
  const db = { transaction: () => transaction, close: vi.fn() };
  vi.stubGlobal('indexedDB', {
    open: () => {
      const opening = { result: db, onsuccess: null as (() => void) | null };
      queueMicrotask(() => opening.onsuccess?.());
      return opening;
    },
  });
  return { request, transaction };
}

afterEach(() => vi.unstubAllGlobals());

describe('offline storage acknowledgement', () => {
  const operations = [
    { name: 'saving a transaction', run: () => enqueueOfflineTransaction({ idempotencyKey: 'entry' } as QueuedTransaction) },
    { name: 'removing a synced transaction', run: () => dequeueOfflineTransaction('entry') },
    { name: 'removing a synced account operation', run: () => removeOfflineAccountOperation('transfer') },
  ];

  it.each(operations)('waits for commit when $name', async ({ run }) => {
    const { request, transaction } = controlledDatabase();
    let acknowledged = false;
    const work = run().then(() => { acknowledged = true; });
    await vi.waitFor(() => expect(transaction.oncomplete || request.onsuccess).toBeTruthy());
    request.onsuccess?.();
    await Promise.resolve();
    expect(acknowledged).toBe(false);
    transaction.oncomplete?.();
    await work;
    expect(acknowledged).toBe(true);
  });

  it.each(operations)('surfaces a later abort when $name', async ({ run }) => {
    const { request, transaction } = controlledDatabase();
    const work = run();
    const rejected = expect(work).rejects.toThrow(/aborted/);
    await vi.waitFor(() => expect(transaction.onabort || request.onsuccess).toBeTruthy());
    request.onsuccess?.();
    transaction.onabort?.();
    await rejected;
  });
});

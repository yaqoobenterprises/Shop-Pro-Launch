async function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('shop-pro-accounting-import-review-v1', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('reviews');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error('Import review storage could not open. Keep the original source files and retry.'));
  });
}
export async function importReview<T>(ownerKey: string, change?: { save: T } | { clear: true }): Promise<T | undefined> {
  const db = await database();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const transaction = db.transaction('reviews', change ? 'readwrite' : 'readonly');
      const store = transaction.objectStore('reviews');
      const request = change ? 'clear' in change ? store.delete(ownerKey) : store.put(change.save, ownerKey) : store.get(ownerKey);
      transaction.oncomplete = () => resolve(change ? undefined : request.result);
      transaction.onabort = () => reject(new Error('The import review could not be saved. Your previous classifications remain available.'));
      transaction.onerror = () => { /* onabort reports the storage failure. */ };
    });
  } finally { db.close(); }
}

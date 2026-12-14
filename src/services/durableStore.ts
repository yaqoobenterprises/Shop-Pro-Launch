/** All writes resolve only after IndexedDB commits. No volatile fallback for business records. */
const database = 'shop-pro-work';
export async function openWorkDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') throw new Error('Device storage unavailable. Enable browser storage before saving.');
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(database, 1);
    request.onupgradeneeded = () => {
      for (const name of ['outbox', 'drafts', 'cache']) request.result.createObjectStore(name);
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}
export async function durableStore<T>(store: 'outbox' | 'drafts' | 'cache', mode: IDBTransactionMode,
  operation: (records: IDBObjectStore) => IDBRequest): Promise<T> {
  const db=await openWorkDatabase();
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction(store, mode);
    const request = operation(transaction.objectStore(store));
    transaction.oncomplete = () => { db.close(); resolve(request.result as T); };
    transaction.onabort = transaction.onerror = () => { db.close(); reject(transaction.error || new Error('Device save failed.')); };
  });
}
export const readDevice = <T>(store: 'drafts' | 'cache', key: string) => durableStore<T | undefined>(store, 'readonly', rows => rows.get(key));
export const writeDevice = (store: 'drafts' | 'cache', key: string, value: unknown) => durableStore(store, 'readwrite', rows => rows.put(value, key));
export const removeDevice = (store: 'drafts' | 'cache', key: string) => durableStore(store, 'readwrite', rows => rows.delete(key));

export async function writeWorkBatch(operations:{store:'outbox'|'drafts';key:string;value?:unknown;remove?:boolean}[]) {
 const db=await openWorkDatabase();
 await new Promise<void>((resolve,reject)=>{
  const tx=db.transaction([...new Set(operations.map(row=>row.store))],'readwrite');
  for(const row of operations){const store=tx.objectStore(row.store);if(row.remove)store.delete(row.key);else store.put(row.value,row.key);}
  tx.oncomplete=()=>{db.close();resolve();};tx.onabort=tx.onerror=()=>{db.close();reject(tx.error||new Error('Device save failed.'));};
 });
}

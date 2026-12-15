const queues = new Map<string, Promise<unknown>>();

/** Serialize restore and replay across tabs where the browser supports Web Locks. */
export async function withDeviceLedgerLock<T>(shop: string, work: () => Promise<T>): Promise<T> {
  const key = "shop-pro:device-ledger:" + shop;
  if (typeof navigator !== "undefined" && navigator.locks) return navigator.locks.request(key, work);
  const task = (queues.get(key) ?? Promise.resolve()).catch(() => {}).then(work);
  queues.set(key, task);
  try { return await task; }
  finally { if (queues.get(key) === task) queues.delete(key); }
}

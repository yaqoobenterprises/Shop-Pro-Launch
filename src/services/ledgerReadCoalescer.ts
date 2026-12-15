import { getSecurityGeneration } from "../lib/security";
const pending = new Map<string, Promise<unknown>>();
/** Reuse only concurrent supporting reads. No settled financial data is retained. */
export function coalesceLedgerRead<T>(key: string, load: () => Promise<T>): Promise<T> {
  const generation = getSecurityGeneration();
  key = `${generation}:${key}`;
  const current = pending.get(key);
  if (current) return current as Promise<T>;
  const request = load().then(value => {
    if (generation !== getSecurityGeneration()) throw new Error("The active workspace changed.");
    return value;
  }).finally(() => { if (pending.get(key) === request) pending.delete(key); });
  pending.set(key, request);
  return request;
}

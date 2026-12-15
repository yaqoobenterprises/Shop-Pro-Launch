/** A local change asks mounted views to re-read; it never asserts cloud success. */
export const LOCAL_LEDGER_CHANGE_EVENT = 'shop-pro:local-ledger-change';

/** A reconnect check is not a ledger change unless queued work actually posted. */
export function hasSyncedLedgerChanges(event: Event): boolean {
  const count = (event as CustomEvent<{ syncedCount?: number }>).detail?.syncedCount;
  return typeof count === 'number' && count > 0;
}

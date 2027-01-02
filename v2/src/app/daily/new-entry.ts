import { useSyncExternalStore } from "react";
import type { EntryKind } from "../../engine/types";

/** What to open the drawer with: a kind, and for a transfer which account it comes from and goes to. */
export type NewEntryRequest = {
  kind?: EntryKind;
  from?: string;
  to?: string;
  person?: string;
  amount?: string;
};
type Open = NewEntryRequest & { key: number };
let current: Open | null = null,
  next = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(fn => fn());
/** Opens the New entry drawer from anywhere: the sidebar button, the N key, a card's action. */
export function openNewEntry(request: NewEntryRequest = {}) {
  current = { ...request, key: ++next };
  emit();
}
export function closeNewEntry() {
  current = null;
  emit();
}
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
export function useNewEntryOpen() {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
}

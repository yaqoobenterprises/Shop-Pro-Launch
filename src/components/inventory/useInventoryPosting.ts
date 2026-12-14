import { useState } from 'react';
import { useSubmissionGuard } from '../../hooks/useSubmissionGuard';
import { InventoryWriteError } from '../../services/inventoryService';

interface Attempt<T> { id: string; input: T }

export function useInventoryPosting<T>(storageKey: string, post: (id: string, input: T) => Promise<void>, onPosted: (id: string) => void) {
  const [pending, setPending] = useState<Attempt<T> | null>(() => {
    try {
      return JSON.parse(sessionStorage.getItem(storageKey) || 'null') as Attempt<T> | null;
    } catch {
      return null;
    }
  });
  const [error, setError] = useState('');
  const { busy, run } = useSubmissionGuard();
  const submit = (input?: T) => run(async () => {
    if (!pending && input === undefined) return;
    const attempt = pending ?? { id: crypto.randomUUID(), input: input as T };
    setError('');
    try {
      // Store the complete request before contacting the server, so a reload
      // after a lost acknowledgement retries the same document or payment.
      sessionStorage.setItem(storageKey, JSON.stringify(attempt));
    } catch {
      setError('This browser could not retain the posting reference. Allow session storage and try again.');
      return;
    }
    setPending(attempt);
    try {
      await post(attempt.id, attempt.input);
    } catch (failure) {
      if (failure instanceof InventoryWriteError && !failure.uncertain) {
        sessionStorage.removeItem(storageKey);
        setPending(null);
      }
      setError(failure instanceof Error ? failure.message : 'The posting could not be confirmed.');
      return;
    }
    sessionStorage.removeItem(storageKey);
    setPending(null);
    onPosted(attempt.id);
  });
  return { pending, error, busy, submit };
}

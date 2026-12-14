import { useEffect, useState } from 'react';
import { queuePosting } from '../../services/postingOutbox';
import { getSecurityPrincipal } from '../../lib/security';
import { useSubmissionGuard } from '../../hooks/useSubmissionGuard';
import { readDevice, removeDevice, writeDevice } from '../../services/durableStore';
interface Attempt<T> { id: string; input: T }
export function useInventoryPosting<T>(storageKey: string, post: (id: string, input: T) => Promise<void>, onPosted: (id: string) => void) {
  const user = getSecurityPrincipal()?.id || '';
  const key = `${user}:${storageKey}`;
  const [pending, setPending] = useState<Attempt<T> | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const { busy, run } = useSubmissionGuard();
  useEffect(() => {
    let active = true;
    void (async () => {
      let saved = await readDevice<Attempt<T>>('drafts', key);
      // Preserve requests retained by the old version before moving away from sessionStorage.
      const legacy = sessionStorage.getItem(storageKey);
      if (!saved && legacy) { saved = JSON.parse(legacy); await writeDevice('drafts', key, saved); sessionStorage.removeItem(storageKey); }
      if (active) { setPending(saved || null); setReady(true); }
    })().catch(() => { if (active) setError('Device storage unavailable. Nothing has been sent.'); });
    return () => { active = false; };
  }, [key, storageKey]);
  const submit = (input?: T) => run(async () => {
    if (!ready || (!pending && input === undefined)) return;
    const attempt = pending ?? { id: crypto.randomUUID(), input: input as T };
    setError('');
    try {
      if(storageKey.includes(':document:') && input !== undefined) {
        const principal=getSecurityPrincipal();
        const documentInput=attempt.input as unknown as {correction?:unknown;lines:{materials_used?:unknown}[]};
        if(!principal||principal.organizationId!==storageKey.split(':')[1])throw new Error('Shop session changed. Reopen this entry.');
        await queuePosting(principal.organizationId,attempt.id,documentInput.correction?'correct_shop_document':'record_shop_document',
          {target_shop:principal.organizationId,document_key:attempt.id,payload:attempt.input},{key,value:attempt});
      } else await writeDevice('drafts', key, attempt);
      setPending(attempt);
      await post(attempt.id, attempt.input);
      await removeDevice('drafts', key);
      setPending(null);
      onPosted(attempt.id);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Entry could not be confirmed. Retry with the same reference.');
    }
  });
  return { pending, error, busy: busy || !ready, submit };
}

import { useRef, useState } from 'react';
import { getSecurityPrincipal } from '../lib/security';
import { partyService, PartyRequestError } from '../services/partyService';
import type { PartyAction, PartyContact } from '../types/parties';
interface Pending { operation: string; action: PartyAction; data: Record<string, unknown> }
export function usePartyCommand(org: string, onSaved: (contact: PartyContact) => void) {
  const key = `shop-pro:party-pending:${org}:${getSecurityPrincipal()?.id}`;
  const [pending, setPending] = useState<Pending | null>(() => {
    try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; }
  });
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const running = useRef(false);
  async function execute(request: Pending) {
    if (running.current) return;
    running.current = true; setBusy(true); setError('');
    async function post() {
      try {
        const stored: Pending | null = JSON.parse(localStorage.getItem(key) || 'null');
        if (stored && stored.operation !== request.operation) {
          setPending(stored); setError('Another saved operation needs confirmation first.'); return;
        }
        localStorage.setItem(key, JSON.stringify(request)); setPending(request);
      } catch { setError('Browser storage is unavailable. Enable it before saving.'); return; }
      try {
        const contact = await partyService.write(org, request.operation, request.action, request.data);
        try { localStorage.removeItem(key); } catch { /* Exact replay remains safe. */ }
        setPending(null); onSaved(contact);
      } catch (failure) {
        const accessBlocked = /access required|sign in|session|account changed/i.test(failure instanceof Error ? failure.message : '');
        // A retry may follow an earlier successful commit: never discard its identity on an access error.
        if (failure instanceof PartyRequestError && failure.definitive && !(pending && accessBlocked)) {
          try { localStorage.removeItem(key); } catch { /* Retained operation may be retried safely. */ }
          setPending(null);
        }
        setError(failure instanceof Error ? failure.message : 'The save could not be confirmed. Retry the same operation.');
      }
    }
    try {
      // Serialize the device/account recovery slot across tabs where Web Locks are supported.
      if (navigator.locks) await navigator.locks.request(key, post); else await post();
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not start the save. Please retry.'); }
    finally { setBusy(false); running.current = false; }
  }
  return { pending, busy, error, clearError: () => setError(''),
    run: (action: PartyAction, data: Record<string, unknown>) => {
      if (!busy && !pending) return execute({ operation: crypto.randomUUID(), action, data });
    }, retry: () => { if (pending && !busy) return execute(pending); },
  };
}

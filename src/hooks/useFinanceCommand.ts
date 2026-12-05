import { useState } from 'react';
import type { FinanceCommand, FinancePayload, FinanceReceipt } from '../types/finance';
import { financeDraftService, type FinanceDraft } from '../services/financeDraftService';

export function useFinanceCommand(org: string, onPosted: () => void) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [draft, setDraft] = useState<FinanceDraft | null>(null), [receipt, setReceipt] = useState<FinanceReceipt | null>(null);
  async function run(command: FinanceCommand, kind: string, payload: FinancePayload, saveOnly = false) {
    if (busy || (draft && draft.state !== 'DRAFT')) return;
    setBusy(true); setError(''); setReceipt(null);
    try {
      const saved = await financeDraftService.save(org, command, kind, payload, draft?.id, draft?.revision);
      setDraft(saved);
      if (!saveOnly) {
        const posted = await financeDraftService.submit(org, saved.id);
        setReceipt(posted); setDraft(null); onPosted();
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save this work.');
      const saved = await financeDraftService.list(org).catch(() => []);
      // The persisted state determines whether this intent is safe to edit.
      setDraft(current => saved.find(item => item.id === current?.id) || current);
    } finally { setBusy(false); }
  }
  async function retry() {
    if (!draft || busy) return;
    setBusy(true); setError('');
    try { const posted = await financeDraftService.submit(org, draft.id); setReceipt(posted); setDraft(null); onPosted(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Retry failed.'); }
    finally { setBusy(false); }
  }
  return { run, retry, busy, error, draft, receipt, locked: busy || Boolean(receipt) || Boolean(draft && draft.state !== 'DRAFT'), setError,
    reset: () => { setDraft(null); setReceipt(null); setError(''); } };
}

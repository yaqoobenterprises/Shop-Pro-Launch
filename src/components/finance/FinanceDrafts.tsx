import { useEffect, useState } from 'react';
import { Button } from '../ui/button';
import { financeDraftService, type FinanceDraft } from '../../services/financeDraftService';
import { formatPKR } from '../../lib/financeMoney';
import type { FinanceItem, FinanceParty } from '../../types/finance';
import type { FinanceAccount } from '../../types/finance';
import { FinanceDraftSummary } from './FinanceDraftSummary';

export function FinanceDrafts({ org, items, parties, accounts, onPosted }: { org: string; items: FinanceItem[]; parties: FinanceParty[]; accounts: FinanceAccount[]; onPosted: () => void }) {
  const [drafts, setDrafts] = useState<FinanceDraft[]>([]), [error, setError] = useState(''), [busy, setBusy] = useState(''), [reviewed, setReviewed] = useState('');
  useEffect(() => { let active = true; void financeDraftService.list(org).then(rows => { if (active) setDrafts(rows); }).catch(failure => { if (active) setError(failure.message); }); return () => { active = false; }; }, [org]);
  async function post(draft: FinanceDraft) {
    if (reviewed !== draft.id) return;
    setBusy(draft.id); setError('');
    try { await financeDraftService.submit(org, draft.id); onPosted(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not confirm posting.'); }
    finally { setDrafts(await financeDraftService.list(org).catch(() => [])); setBusy(''); setReviewed(''); }
  }
  async function cancel(draft: FinanceDraft) {
    if (reviewed !== draft.id) return;
    setBusy(draft.id); setError('');
    try { const result = await financeDraftService.cancel(org, draft.id, 'User reviewed and cancelled unused draft'); if (result.receipt) onPosted(); setDrafts(await financeDraftService.list(org)); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Cancellation could not be confirmed.'); }
    finally { setBusy(''); setReviewed(''); }
  }
  return <section className="space-y-5"><h2 className="text-xl font-semibold">Drafts on this device</h2><p className="text-sm text-muted-foreground">Only drafts belonging to this user and shop are shown. Reconnecting never posts them automatically. Review dates, amounts and current stock before posting.</p>{error && <p role="alert" className="text-destructive">{error}</p>}{!drafts.length && <p>No saved drafts on this device.</p>}{drafts.map(draft => <article key={draft.id} className="space-y-3 rounded-xl border border-input p-4"><div className="flex flex-wrap justify-between gap-3"><h3 className="font-semibold">{draft.kind} · {String(draft.payload.businessDate || '')}</h3><span className="text-sm">{draft.receipt ? `Confirmed ${draft.receipt.number}` : draft.state === 'DISCARDED' ? 'Cancelled before posting' : draft.state === 'DRAFT' ? 'Saved for review' : 'Awaiting confirmation'}</span></div>{draft.payload.partyId && <p className="text-sm">{parties.find(p => p.id === draft.payload.partyId)?.name || 'Selected customer / supplier'}</p>}{Array.isArray(draft.payload.lines) && <ul className="space-y-1 text-sm">{draft.payload.lines.map((line: Record<string, string>, index: number) => <li key={index}>{items.find(i => i.id === line.itemId)?.name || 'Source item'} × {line.quantity}{line.rateMinor ? ` at ${formatPKR(line.rateMinor)}` : ''}</li>)}</ul>}{typeof draft.payload.amountMinor === 'string' && <p className="font-medium">{formatPKR(draft.payload.amountMinor)}</p>}<details className="rounded-lg bg-muted/30 p-3" open={!draft.receipt}><summary className="mb-3 cursor-pointer font-medium">Review all saved amounts and details</summary><FinanceDraftSummary payload={draft.payload} items={items} parties={parties} accounts={accounts} /></details>{draft.error && <p className="text-sm text-destructive">{draft.error}</p>}{!draft.receipt && draft.state !== 'DISCARDED' && <><label className="flex gap-3 text-sm"><input type="checkbox" checked={reviewed === draft.id} onChange={e => setReviewed(e.target.checked ? draft.id : '')} />I reviewed this saved entry and want to confirm its original submission.</label><Button variant="outline" disabled={Boolean(busy) || reviewed !== draft.id} onClick={() => void post(draft)}>{busy === draft.id ? 'Checking receipt…' : 'Confirm / retry saved entry'}</Button><Button variant="ghost" disabled={Boolean(busy) || reviewed !== draft.id} onClick={() => void cancel(draft)}>Cancel if unposted</Button></>}</article>)}</section>;
}

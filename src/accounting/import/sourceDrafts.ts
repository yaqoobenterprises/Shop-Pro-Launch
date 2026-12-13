import { businessDate, positiveMinor } from '../core/money';
import type { BookData, SourceDraft } from '../core/types';
import type { LegacySupplement } from './types';

/** Derive historical proposal status from source records; never create accounting entries. */
export function draftsFromSupplement(source: LegacySupplement): SourceDraft[] {
  if (source.drafts === undefined) return [];
  if (!Array.isArray(source.drafts)) throw new Error('The archived source drafts are not a valid array.');
  return source.drafts.map(draft => {
    const amount = positiveMinor(draft.amount_paisa), date = businessDate(draft.business_date);
    const candidates = (source.transactions ?? []).filter(transaction =>
      (!draft.organization_id || !transaction.organization_id || transaction.organization_id === draft.organization_id)
      && (transaction.id === draft.id || Boolean(draft.idempotency_key && transaction.idempotency_key === draft.idempotency_key)));
    const linked = candidates.length === 1 ? candidates[0] : undefined;
    const matches = linked && linked.type === draft.type && linked.amount_paisa === amount && linked.business_date === date
      && (linked.category_id ?? null) === (draft.category_id ?? null) && (linked.adjustment_dir ?? null) === (draft.adjustment_dir ?? null);
    const status: SourceDraft['status'] = matches && linked.status === 'active' ? 'linked-active' : matches && linked.status === 'voided' ? 'linked-voided' : 'unposted-review';
    const reviewReason = status !== 'unposted-review' ? undefined : candidates.length > 1 ? 'Multiple historical transactions match this source draft.'
      : linked ? 'The linked historical transaction does not match all draft financial fields.' : 'No posted transaction was linked to this source draft at migration.';
    return { id: draft.id, date, type: draft.type, amount, description: draft.raw_text || draft.note || 'Legacy source draft', createdAt: draft.created_at,
      status, linkedSourceId: linked?.id, pendingReview: status === 'unposted-review', reviewReason };
  });
}

/** Read only the immutable archived supplement, even when a later journal uses similar text. */
export function preservedSourceDrafts(book: BookData): SourceDraft[] {
  const drafts = new Map<string, SourceDraft>();
  for (const archive of book.importArchives ?? []) {
    for (const row of archive.rows) {
      if (row.kind !== 'authoritative-supplement') continue;
      let source: LegacySupplement;
      try { source = JSON.parse(row.json) as LegacySupplement; }
      catch { throw new Error('The archived authoritative source could not be read. Preserve the original backup for review.'); }
      for (const draft of draftsFromSupplement(source)) drafts.set(`${source.organizationId ?? ''}:${draft.id}`, draft);
    }
  }
  return [...drafts.values()].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}

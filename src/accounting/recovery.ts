import { assertSnapshot, normalizeReconciliation, type BookSnapshot } from './repository';
import { lockBook, reconcile } from './commands';
import { sourceHash } from './import/csv';

export async function prepareRestore(text: string) {
  if (text.length > 30_000_000) throw new Error('This backup is too large for interactive restore.');
  let exported: { format?: string; book?: BookSnapshot };
  try { exported = JSON.parse(text); } catch { throw new Error('Select a valid Shop Pro accounting JSON backup.'); }
  if (exported.format !== 'shop-pro-accounting-backup-v1' || !exported.book) throw new Error('This file is not a supported accounting backup.');
  const source = exported.book;
  assertSnapshot(source);
  if (source.fiscalStartMonth !== 7 || !source.name?.trim() || source.name.length > 120) throw new Error('The backup business settings do not match this book’s PKR July–June configuration.');
  const reconciliations = (source.reconciliations || []).map(normalizeReconciliation).sort((a, b) => a.from.localeCompare(b.from));
  let verified: BookSnapshot = { ...source, lockedThrough: undefined, lockDate: undefined, reconciliations: [] };
  for (const entry of reconciliations) verified = reconcile(verified, entry);
  if (source.lockedThrough || source.lockDate) verified = lockBook({ ...verified, lockedThrough: undefined }, source.lockedThrough || source.lockDate!);
  return { source: verified, hash: await sourceHash(text) };
}
export function restoreEmptyBook(current: BookSnapshot, source: BookSnapshot): BookSnapshot {
  if (current.journals.length || current.parties.length || current.documents.length || current.allocations.length || current.reconciliations.length || current.importArchives?.length) throw new Error('Restore requires an empty book. Existing financial records will never be overwritten.');
  return { ...source, bookId: current.bookId, revision: current.revision, localAudit: current.localAudit };
}

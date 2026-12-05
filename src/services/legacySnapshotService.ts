import { getSecurityPrincipal } from '../lib/security';
import { financeService } from './financeService';
import type { TransactionFilter } from './ledgerService';
import type { Transaction } from '../types/ledger';
import type { SnapshotTransactions } from './ledgerReadPolicy';
import { getOfflineQueue } from './offlineQueue';

interface Snapshot { source: string; scope: string; asOf: string; complete: boolean; totalCount: string; rows: Record<string, unknown>[] }
export async function loadLegacySnapshot(filter: Omit<TransactionFilter, 'limit' | 'offset'>): Promise<SnapshotTransactions> {
  const principal = getSecurityPrincipal();
  if (!principal) throw new Error('Sign in before loading complete historical records.');
  const snapshot = await financeService.legacySnapshot<Snapshot>(principal.organizationId, filter);
  if (snapshot?.source !== 'CLOUD' || snapshot.scope !== 'SHOP_LEGACY' || snapshot.complete !== true || !Array.isArray(snapshot.rows)
    || !/^\d+$/.test(snapshot.totalCount) || Number(snapshot.totalCount) !== snapshot.rows.length || !Number.isFinite(Date.parse(snapshot.asOf))) {
    throw new Error('The history snapshot could not be verified. No partial or cached export was used.');
  }
  const ids = new Set<string>();
  let totalAbsolute = 0n;
  const rows: SnapshotTransactions = snapshot.rows.map(row => {
    if (typeof row.id !== 'string' || ids.has(row.id) || row.organization_id !== principal.organizationId || typeof row.amount_paisa !== 'string'
      || !/^\d+$/.test(row.amount_paisa) || BigInt(row.amount_paisa) > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new Error('Historical records contain an unsupported amount or inconsistent identity. The export was stopped to preserve exact values.');
    }
    ids.add(row.id);
    totalAbsolute += BigInt(row.amount_paisa);
    if (totalAbsolute > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('This legacy range exceeds exact numeric reporting limits. Choose a shorter range.');
    return { ...row, amount_paisa: Number(row.amount_paisa) } as unknown as Transaction;
  });
  const pendingLegacyOnDevice = await getOfflineQueue().then(queue => queue.filter(entry => entry.organizationId === principal.organizationId && entry.createdBy === principal.id).length).catch(() => null);
  if (getSecurityPrincipal()?.id !== principal.id || getSecurityPrincipal()?.organizationId !== principal.organizationId) throw new Error('Sign-in changed while reading history. Reopen the export.');
  Object.defineProperty(rows, 'snapshot', { value: { source: 'CLOUD', scope: 'SHOP_LEGACY', asOf: snapshot.asOf, complete: true, pendingIncluded: false, pendingLegacyOnDevice }, enumerable: false });
  return rows;
}

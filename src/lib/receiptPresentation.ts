import type { Transaction } from '../types/ledger';
import { ENTRY_TYPE_LABELS } from './entryLabels';
import { formatPaisa } from './money';
import { formatBusinessDateTime } from '../regional/format';

/** Shared screen/print presentation only; never used to post account movements. */
export function receiptAmount(transaction: Transaction): string {
  const outgoing = transaction.type === 'expense' || transaction.type === 'withdrawal'
    || (transaction.type === 'adjustment' && transaction.adjustment_dir === 'out');
  return `${outgoing ? '−' : ''}${formatPaisa(transaction.amount_paisa)}`;
}

export function receiptTypeLabel(transaction: Transaction): string {
  const label = ENTRY_TYPE_LABELS[transaction.type];
  if (transaction.type !== 'adjustment') return label;
  return `${label} · ${transaction.adjustment_dir === 'in' ? 'Increase'
    : transaction.adjustment_dir === 'out' ? 'Decrease' : 'Direction unavailable'}`;
}

export function receiptRecordedAt(timestamp: string): string {
  return timestamp && Number.isFinite(new Date(timestamp).getTime())
    ? formatBusinessDateTime(timestamp) : 'Not recorded';
}

export function entryStatusLabel(transaction: Transaction): string {
  if (transaction.status === 'voided') return 'Voided';
  if (transaction.local_posting === 'failed') return 'Posting failed';
  return transaction.local_posting ? 'Pending posting' : 'Active';
}

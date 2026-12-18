import type { Transaction } from '../types/ledger';
import { ENTRY_TYPE_LABELS } from './entryLabels';
import { formatPaisa } from './money';
import { formatBusinessDateTime } from '../regional/format';

/** Shared screen/print presentation only; never used to post account movements. */
export function receiptAmount(transaction: Transaction): string {
  const outgoing = transaction.type === 'expense' || transaction.type === 'withdrawal' || transaction.type === 'supplier_payment' || transaction.type === 'loan_lent' || transaction.type === 'asset_purchase'
    || (transaction.type === 'adjustment' && transaction.adjustment_dir === 'out');
  return `${outgoing ? '−' : ''}${formatPaisa(transaction.amount_paisa)}`;
}

export function receiptTypeLabel(transaction: Transaction): string {
  if (transaction.source_kind === 'credit_sale') return 'Credit sale';
  if (transaction.type==='asset_purchase' && transaction.source_kind==='credit_bill') return 'Asset purchase on credit';
  if (transaction.source_kind === 'credit_bill') return 'Credit expense';
  const label = String(transaction.type) === "investment" ? "Investment (legacy)" : ENTRY_TYPE_LABELS[transaction.type] ?? "Unclassified entry";
  if (transaction.type !== 'adjustment') return label;
  return `${label} · ${transaction.adjustment_dir === 'in' ? 'Increase'
    : transaction.adjustment_dir === 'out' ? 'Decrease' : 'Direction unavailable'}`;
}

export function receiptRecordedAt(timestamp: string): string {
  return timestamp && Number.isFinite(new Date(timestamp).getTime())
    ? formatBusinessDateTime(timestamp) : 'Not recorded';
}

/** Signed effect of an active Cash Book entry on its account. */
export function postedAccountChange(transaction: Transaction): number | null {
  if (transaction.status === "voided") return 0;
  if (transaction.source_kind === 'credit_sale' || transaction.source_kind === 'credit_bill') return 0;
  switch (String(transaction.type)) {
    case "income": case "capital_in": case "investment": case "customer_receipt": case "loan_borrowed": return transaction.amount_paisa;
    case "expense": case "withdrawal": case "supplier_payment": case "loan_lent": case "asset_purchase": return -transaction.amount_paisa;
    case "adjustment":
      if (transaction.adjustment_dir === "in") return transaction.amount_paisa;
      if (transaction.adjustment_dir === "out") return -transaction.amount_paisa;
  }
  return null;
}

import type { ReactNode } from 'react';
import { formatPKR } from '../../lib/financeMoney';
import type { FinanceAccount, FinanceItem, FinanceParty, FinancePayload } from '../../types/finance';
export const FINANCE_DRAFT_LABELS: Record<string, string> = { businessDate: 'Business date', documentDate: 'Original document date', dueDate: 'Agreed due date',
  partyId: 'Customer / supplier', providerId: 'Ticket provider', itemId: 'Item / service', accountId: 'Account', fromAccountId: 'From account', toAccountId: 'To account',
  referenceId: 'Source document', lineId: 'Source bill line', invoiceId: 'Unpaid bill', jobId: 'Job', quantity: 'Quantity', rateMinor: 'Rate', discountMinor: 'Discount',
  amountMinor: 'Amount', totalMinor: 'Total', valueMinor: 'Stock carrying cost', costMinor: 'Original cost', depreciationMinor: 'Depreciation to date',
  providerMinor: 'Provider share', feeMinor: 'Own fee / commission', providerRefundMinor: 'Provider refund', feeRefundMinor: 'Own fee refunded',
  applyAdvanceMinor: 'Existing advance used', interestMinor: 'Interest included', countedMinor: 'Counted / statement balance',
  lines: 'Bill / stock lines', journal: 'Opening account balances', stock: 'Opening stock', assets: 'Equipment', payments: 'Cash / bank / wallet movements',
  allocations: 'Bills settled', counts: 'Account counts', reason: 'Reason', description: 'Description', name: 'Name', direction: 'Stock direction',
  providerConfirmed: 'Provider refundable amount confirmed', paperReviewed: 'Daily paper use reviewed', bankReviewed: 'Bank and wallet statements reviewed',
  verified: 'Opening balances verified', legacyReviewed: 'Historical pending work reviewed', acquisitionDate: 'Acquired on' };
export function FinanceDraftSummary({ payload, items, parties, accounts }: { payload: FinancePayload; items: FinanceItem[]; parties: FinanceParty[]; accounts: FinanceAccount[] }) {
  function value(key: string, entry: unknown, depth: number): ReactNode {
    if (entry === null || entry === undefined || entry === '') return <span className="text-muted-foreground">Not specified</span>;
    if (typeof entry === 'boolean') return entry ? 'Yes' : 'No';
    if (typeof entry === 'string') {
      if (key.endsWith('Minor') && /^-?\d+$/.test(entry)) return formatPKR(entry);
      if (['partyId', 'providerId'].includes(key)) return parties.find(p => p.id === entry)?.name || 'Saved party (reload the full party list to see its name)';
      if (key === 'itemId') return items.find(i => i.id === entry)?.name || 'Saved item';
      if (key.includes('AccountId') || key === 'accountId') return accounts.find(a => a.id === entry)?.name || 'Saved account';
      return entry;
    }
    if (Array.isArray(entry)) return <ol className="space-y-3">{entry.map((row, index) => <li key={index} className="rounded-lg border border-input p-3">{value('', row, depth + 1)}</li>)}</ol>;
    if (typeof entry === 'object' && depth < 5) return <dl className="space-y-2">{Object.entries(entry).filter(([field]) => field !== 'jobVersion').map(([field, child]) => <div key={field} className="grid gap-1 sm:grid-cols-[minmax(8rem,1fr)_2fr]"><dt className="text-muted-foreground">{FINANCE_DRAFT_LABELS[field] || field}</dt><dd className="min-w-0 break-words">{value(field, child, depth + 1)}</dd></div>)}</dl>;
    return String(entry);
  }
  return <div className="text-sm">{value('', payload, 0)}</div>;
}

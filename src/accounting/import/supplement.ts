import { minor, parseMoney, positiveMinor, sumMinor } from '../core/money';
import { assertPostingDate } from '../core/journal';
import type { Journal } from '../core/types';
import type { ImportIssue, LegacySupplement } from './types';

export function supplementalJournals(supplement: LegacySupplement, paymentIds: Map<string, string>, issues: ImportIssue[]): Journal[] {
  const journals: Journal[] = [], ids = new Set<string>();
  const movementIds = new Set<string>();
  for (const movement of supplement.movements) {
    if (!movement.id || movementIds.has(movement.id) || !paymentIds.has(movement.account_id)) issues.push({ severity: 'error', code: 'invalid-source-movement', sourceId: movement.id, message: 'Authoritative source movement IDs must be unique and belong to an identified payment account.' });
    movementIds.add(movement.id);
  }
  for (const transfer of supplement.transfers) {
    try {
      if (!transfer.id || ids.has(transfer.id)) throw new Error('Duplicate or missing transfer ID.');
      ids.add(transfer.id);
      if (transfer.status.toLowerCase() !== 'active') continue;
      if (transfer.account_posted === false) throw new Error('Transfer is not posted in the source ledger.');
      const from = paymentIds.get(transfer.from_account_id), to = paymentIds.get(transfer.to_account_id);
      const amount = positiveMinor(parseMoney(String(transfer.amount)));
      assertPostingDate(transfer.date);
      if (!from || !to || from === to) throw new Error('Transfer accounts are missing or identical.');
      if (!Number.isFinite(Date.parse(transfer.created_at))) throw new Error('Transfer timestamp is invalid.');
      const id = `legacy-transfer-${transfer.id}`;
      journals.push({ id, date: transfer.date, reference: `LEGACY-TRANSFER-${transfer.id}`, memo: transfer.notes || 'Legacy account transfer', createdAt: transfer.created_at, status: 'posted', sourceId: `transfer:${transfer.id}`,
        lines: [{ id: `${id}-to`, accountId: to, debit: amount, credit: 0 }, { id: `${id}-from`, accountId: from, debit: 0, credit: amount }] });
    } catch (error) { issues.push({ severity: 'error', code: 'invalid-transfer', sourceId: transfer.id, message: error instanceof Error ? error.message : String(error) }); }
  }
  for (const account of supplement.paymentAccounts) {
    try {
      minor(account.balance_paisa);
      const opening = parseMoney(String(account.opening_balance));
      if (opening !== 0) throw new Error('Nonzero source opening balance requires its business date and an explicitly reviewed opening journal.');
      const movementTotal = sumMinor(supplement.movements.filter(item => item.account_id === account.id).map(item => minor(item.amount_paisa)));
      if (sumMinor([opening, movementTotal]) !== account.balance_paisa) throw new Error('Source movement totals do not reconcile to the recorded payment account balance.');
    } catch (error) { issues.push({ severity: 'error', code: 'source-balance-mismatch', sourceId: account.id, message: error instanceof Error ? error.message : String(error) }); }
  }
  return journals;
}

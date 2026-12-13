import { validateChart } from './chart';
import { assertPostingDate, validateJournal, validatePaymentCash } from './journal';
import { businessDate, positiveMinor, sumMinor } from './money';
import { reconcileControls } from './subledgers';
import { validateAllocationHistory } from './allocations';
import type { BookData } from './types';

const unique = (values: string[], label: string): void => {
  if (values.some(value => !value.trim()) || new Set(values).size !== values.length) throw new Error(`${label} must be present and unique.`);
};

/** Validate private persisted books before accepting a restore or a complete snapshot. */
export function assertBook(book: BookData): void {
  validateChart(book.accounts);
  if (book.lockDate) assertPostingDate(book.lockDate);
  unique(book.journals.map(item => item.id), 'Journal IDs');
  unique(book.journals.map(item => item.reference), 'Journal references');
  unique(book.journals.flatMap(item => item.sourceId ? [item.sourceId] : []), 'Source IDs');
  unique(book.journals.flatMap(item => item.lines.map(line => line.id)), 'Journal line IDs');
  unique(book.parties.map(item => item.id), 'Contact IDs'); unique(book.parties.map(item => item.code), 'Contact codes');
  unique(book.documents.map(item => item.id), 'Document IDs'); unique(book.documents.map(item => item.reference), 'Document references');
  unique(book.allocations.map(item => item.id), 'Allocation IDs');
  for (const party of book.parties) if (!party.name.trim() || !['customer', 'supplier'].includes(party.kind)) throw new Error('A contact requires a name and supported kind.');
  for (const journal of book.journals) {
    assertPostingDate(journal.date);
    validateJournal(journal, book.accounts, { allowInactive: true, skipChart: true });
    validatePaymentCash(book, journal);
    if (journal.reversalOf) {
      const original = book.journals.find(item => item.id === journal.reversalOf);
      if (!original || original.status !== 'posted' || journal.status !== 'posted' || journal.date < original.date || original.reversalOf || book.journals.filter(item => item.reversalOf === original.id).length !== 1) throw new Error('Invalid journal reversal relationship.');
      const source = original.lines.map(line => `${line.accountId}|${line.partyId ?? ''}|${line.documentId ?? ''}|${line.credit}|${line.debit}`).sort();
      const reverse = journal.lines.map(line => `${line.accountId}|${line.partyId ?? ''}|${line.documentId ?? ''}|${line.debit}|${line.credit}`).sort();
      if (source.join('\n') !== reverse.join('\n')) throw new Error('A reversal must exactly reverse its original lines.');
    }
    for (const line of journal.lines) {
      if (!line.partyId) continue;
      const account = book.accounts.find(item => item.id === line.accountId)!;
      const party = book.parties.find(item => item.id === line.partyId), doc = book.documents.find(item => item.id === line.documentId);
      if (!party || party.kind !== (account.control === 'receivable' ? 'customer' : 'supplier') || !doc || doc.partyId !== party.id || (doc.journalId !== journal.id && doc.journalId !== journal.reversalOf)) throw new Error('Control posting has an invalid subsidiary source.');
    }
  }
  for (const doc of book.documents) {
    positiveMinor(doc.total); businessDate(doc.date);
    if (!['invoice', 'bill', 'receipt', 'payment'].includes(doc.kind) || !['posted', 'void'].includes(doc.status)) throw new Error('Invalid source document kind or status.');
    if (doc.dueDate) { businessDate(doc.dueDate); if (doc.dueDate < doc.date) throw new Error('Due date precedes document date.'); }
    const journal = book.journals.find(item => item.id === doc.journalId);
    const party = book.parties.find(item => item.id === doc.partyId);
    const customer = doc.kind === 'invoice' || doc.kind === 'receipt';
    if (!journal || journal.status !== 'posted' || journal.date !== doc.date || !party || party.kind !== (customer ? 'customer' : 'supplier')) throw new Error('Source document is missing its matching posted journal or contact.');
    const controlAmount = sumMinor(journal.lines.filter(line => line.documentId === doc.id).map(line => sumMinor([line.debit, -line.credit])));
    if (controlAmount !== doc.total * (doc.kind === 'invoice' || doc.kind === 'payment' ? 1 : -1)) throw new Error('Source document total disagrees with its control posting.');
    if (doc.status === 'void') {
      if (!doc.voidedDate || !book.journals.some(item => item.reversalOf === doc.journalId && item.date === doc.voidedDate)) throw new Error('A void document requires a dated reversing journal.');
    }
  }
  for (const allocation of book.allocations) {
    positiveMinor(allocation.amount); assertPostingDate(allocation.date);
    if (allocation.voidedDate) assertPostingDate(allocation.voidedDate);
    const doc = book.documents.find(item => item.id === allocation.documentId), payment = book.documents.find(item => item.id === allocation.paymentId);
    const validStatus = (source: typeof doc) => source && (source.status === 'posted' || Boolean(source.voidedDate && allocation.voidedDate && allocation.voidedDate <= source.voidedDate));
    if (!doc || !payment || !validStatus(doc) || !validStatus(payment) || doc.partyId !== payment.partyId || !((doc.kind === 'invoice' && payment.kind === 'receipt') || (doc.kind === 'bill' && payment.kind === 'payment')) || allocation.date < doc.date || allocation.date < payment.date) throw new Error('Invalid payment allocation.');
  }
  validateAllocationHistory(book);
  if (reconcileControls(book).some(item => !item.balanced)) throw new Error('Control accounts do not reconcile to their subsidiary documents.');
}

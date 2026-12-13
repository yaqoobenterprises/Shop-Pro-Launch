import { assertOpenDate, postJournal } from './journal';
import { allocationActiveAt, validateAllocationHistory } from './allocations';
import { businessDate, positiveMinor, sumMinor } from './money';
import { checkRange, postedJournals } from './reports';
import type { Allocation, BookData, ControlReconciliation, DateRange, Document, Journal, LedgerRow, PartyStatement, Settlement } from './types';

export function settlement(book: BookData, source: string | Document, asOf?: string): Settlement {
  if (asOf) businessDate(asOf);
  const doc = typeof source === 'string' ? book.documents.find(item => item.id === source) : source;
  if (!doc) throw new Error('Document does not exist.');
  positiveMinor(doc.total);
  if ((doc.status === 'void' && (!asOf || !doc.voidedDate || asOf >= doc.voidedDate)) || (asOf && doc.date > asOf)) return { documentId: doc.id, total: doc.total, paid: 0, outstanding: 0, status: 'void', overdue: false };
  const allocations = book.allocations.filter(item => allocationActiveAt(item, asOf) && (item.documentId === doc.id || item.paymentId === doc.id));
  const paid = sumMinor(allocations.map(item => item.amount));
  const outstanding = sumMinor([doc.total, -paid]);
  if (outstanding < 0) throw new Error('Document allocations exceed its total.');
  return { documentId: doc.id, total: doc.total, paid, outstanding,
    status: outstanding === 0 ? 'settled' : paid > 0 ? 'partial' : 'unpaid',
    overdue: outstanding > 0 && Boolean(doc.dueDate && asOf && doc.dueDate < asOf) && (doc.kind === 'invoice' || doc.kind === 'bill') };
}

export function postDocument(book: BookData, document: Document, journal: Journal): BookData {
  if (!['invoice', 'bill', 'receipt', 'payment'].includes(document.kind)) throw new Error('Unsupported document kind.');
  positiveMinor(document.total); businessDate(document.date);
  if (document.dueDate) { businessDate(document.dueDate); if (document.dueDate < document.date) throw new Error('Due date cannot precede document date.'); }
  if (!document.id || !document.reference.trim() || document.status !== 'posted') throw new Error('A posted document ID and reference are required.');
  if (book.documents.some(item => item.id === document.id || item.reference === document.reference)) throw new Error('Document already exists.');
  const party = book.parties.find(item => item.id === document.partyId);
  const customer = document.kind === 'invoice' || document.kind === 'receipt';
  if (!party || party.kind !== (customer ? 'customer' : 'supplier')) throw new Error('Select a contact matching the document kind.');
  if (document.journalId !== journal.id || document.date !== journal.date) throw new Error('Document journal and date must match its accounting entry.');
  const next = { ...book, documents: [...book.documents, Object.freeze({ ...document })] };
  return postJournal(next, journal);
}

export function allocatePayment(book: BookData, allocation: Allocation): BookData {
  assertOpenDate(book, allocation.date); positiveMinor(allocation.amount);
  if (allocation.voidedDate || allocation.voidReason) throw new Error('A new allocation cannot already be reversed.');
  if (!allocation.id || book.allocations.some(item => item.id === allocation.id)) throw new Error('Allocation ID must be unique.');
  const doc = book.documents.find(item => item.id === allocation.documentId), payment = book.documents.find(item => item.id === allocation.paymentId);
  if (!doc || !payment || doc.status !== 'posted' || payment.status !== 'posted') throw new Error('Allocate only posted documents and payments.');
  if (!((doc.kind === 'invoice' && payment.kind === 'receipt') || (doc.kind === 'bill' && payment.kind === 'payment')) || doc.partyId !== payment.partyId) throw new Error('A payment can settle only the same contact and book.');
  if (allocation.date < doc.date || allocation.date < payment.date) throw new Error('Allocation cannot precede either source document.');
  const next = { ...book, allocations: [...book.allocations, Object.freeze({ ...allocation })] };
  validateAllocationHistory(next);
  return next;
}

export function partyStatement(book: BookData, partyId: string, range: DateRange = {}): PartyStatement {
  checkRange(range);
  const party = book.parties.find(item => item.id === partyId);
  if (!party) throw new Error('Contact does not exist.');
  const sign = party.kind === 'customer' ? 1 : -1;
  const accounts = new Map(book.accounts.map(item => [item.id, item]));
  let balance = 0, opening = 0;
  const rows: LedgerRow[] = [];
  for (const journal of postedJournals(book, { to: range.to })) {
    for (const line of journal.lines) {
      if (line.partyId !== partyId) continue;
      if (accounts.get(line.accountId)?.control !== (party.kind === 'customer' ? 'receivable' : 'payable')) throw new Error('Contact journal uses the wrong subsidiary control.');
      balance = sumMinor([balance, sign * sumMinor([line.debit, -line.credit])]);
      if (range.from && journal.date < range.from) { opening = balance; continue; }
      rows.push({ journalId: journal.id, lineId: line.id, date: journal.date, reference: journal.reference,
        memo: line.description || journal.memo, debit: line.debit, credit: line.credit, balance,
        partyId, documentId: line.documentId, sourceId: journal.sourceId });
    }
  }
  const documents = book.documents.filter(item => item.partyId === partyId && (!range.to || item.date <= range.to))
    .map(item => ({ ...item, settlement: settlement(book, item, range.to) })).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const outstanding = sumMinor(documents.filter(item => item.kind === 'invoice' || item.kind === 'bill').map(item => item.settlement.outstanding));
  const unallocated = sumMinor(documents.filter(item => item.kind === 'receipt' || item.kind === 'payment').map(item => item.settlement.outstanding));
  return { party, opening, debit: sumMinor(rows.map(row => row.debit)), credit: sumMinor(rows.map(row => row.credit)), closing: balance, rows, documents, outstanding, unallocated };
}

export function reconcileControls(book: BookData, asOf?: string): ControlReconciliation[] {
  const journals = postedJournals(book, { to: asOf });
  return book.accounts.filter(item => item.control).map(account => {
    const sign = account.control === 'receivable' ? 1 : -1;
    const relevant = journals.flatMap(journal => journal.lines.filter(line => line.accountId === account.id));
    const controlBalance = sign * sumMinor(relevant.map(line => sumMinor([line.debit, -line.credit])));
    const subsidiaryBalance = sign * sumMinor(relevant.filter(line => book.parties.some(party => party.id === line.partyId && party.kind === (account.control === 'receivable' ? 'customer' : 'supplier'))).map(line => sumMinor([line.debit, -line.credit])));
    const sourceIds = new Set(relevant.map(line => line.documentId));
    const documentBalance = sumMinor(book.documents.filter(doc => sourceIds.has(doc.id) && (doc.status === 'posted' || (asOf && doc.voidedDate && asOf < doc.voidedDate)) && (!asOf || doc.date <= asOf))
      .map(doc => doc.total * (doc.kind === 'invoice' || doc.kind === 'bill' ? 1 : -1)));
    const difference = sumMinor([controlBalance, -subsidiaryBalance]), documentDifference = sumMinor([controlBalance, -documentBalance]);
    return { accountId: account.id, controlBalance, subsidiaryBalance, documentBalance, difference, documentDifference, balanced: difference === 0 && documentDifference === 0 };
  });
}

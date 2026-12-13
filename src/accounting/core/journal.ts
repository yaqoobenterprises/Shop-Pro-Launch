import { validateChart } from './chart';
import { businessDate, minor, sumMinor } from './money';
import type { Account, BookData, Journal, JournalLine } from './types';

export function validateJournal(journal: Journal, accounts: readonly Account[], options: { allowInactive?: boolean; skipChart?: boolean } = {}): void {
  if (!options.skipChart) validateChart(accounts);
  businessDate(journal.date);
  if (!journal.id || !journal.reference.trim() || !journal.memo.trim()) throw new Error('Journal ID, reference and description are required.');
  if (!['draft', 'posted', 'void'].includes(journal.status)) throw new Error('Invalid journal status.');
  if (!Number.isFinite(Date.parse(journal.createdAt))) throw new Error('Journal creation timestamp is required.');
  if (journal.lines.length < 2) throw new Error('A journal requires at least two lines.');
  const byId = new Map(accounts.map(item => [item.id, item]));
  const lineIds = new Set<string>();
  for (const line of journal.lines) {
    const item = byId.get(line.accountId);
    if (!line.id || lineIds.has(line.id)) throw new Error('Journal line IDs must be unique.');
    lineIds.add(line.id);
    if (!item || (!item.active && !options.allowInactive) || !item.posting) throw new Error('Select an active posting account.');
    minor(line.debit); minor(line.credit);
    if (line.debit < 0 || line.credit < 0 || (line.debit > 0) === (line.credit > 0)) throw new Error('Each journal line requires exactly one positive debit or credit.');
    if (item.control && (!line.partyId || !line.documentId)) throw new Error('Control account lines require a contact and source document.');
    if (!item.control && (line.partyId || line.documentId)) throw new Error('Subsidiary references belong on control account lines.');
  }
  const debit = sumMinor(journal.lines.map(line => line.debit));
  const credit = sumMinor(journal.lines.map(line => line.credit));
  if (debit !== credit) throw new Error('Journal debits and credits must balance.');
}

const postingDateFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' });

/** The single-business posting calendar matches the database's Asia/Karachi boundary. */
export function postingBusinessToday(now = new Date()): string {
  const parts = postingDateFormatter.formatToParts(now);
  const component = (type: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === type)!.value;
  return `${component('year')}-${component('month')}-${component('day')}`;
}

export function assertPostingDate(date: string): void {
  businessDate(date);
  if (date < '1900-01-01' || date > postingBusinessToday()) throw new Error('Posting date must be from 1900-01-01 through today in Asia/Karachi.');
}

export function assertOpenDate(book: BookData, date: string): void {
  assertPostingDate(date);
  if (book.lockDate && date <= book.lockDate) throw new Error(`The books are locked through ${book.lockDate}.`);
}

export function immutableJournal(source: Journal): Journal {
  const lines = source.lines.map(line => Object.freeze({ ...line }));
  Object.freeze(lines);
  return Object.freeze({ ...source, lines });
}

/** A posted journal is append-only. Reversals retain the original and every source link. */
export function postJournal(book: BookData, draft: Journal): BookData {
  assertOpenDate(book, draft.date); validateJournal(draft, book.accounts);
  if (draft.status === 'void') throw new Error('A void source cannot be posted.');
  if (book.journals.some(item => item.id === draft.id || item.reference === draft.reference || (draft.sourceId && item.sourceId === draft.sourceId))) throw new Error('Journal already exists; retry with the original operation ID.');
  if (draft.reversalOf) {
    const original = book.journals.find(item => item.id === draft.reversalOf && item.status === 'posted');
    if (!original || original.reversalOf || draft.date < original.date || book.journals.some(item => item.reversalOf === original.id)) throw new Error('Invalid or duplicate source reversal.');
    const source = original.lines.map(line => `${line.accountId}|${line.partyId ?? ''}|${line.documentId ?? ''}|${line.credit}|${line.debit}`).sort();
    const reversed = draft.lines.map(line => `${line.accountId}|${line.partyId ?? ''}|${line.documentId ?? ''}|${line.debit}|${line.credit}`).sort();
    if (source.join('\n') !== reversed.join('\n')) throw new Error('A reversal must exactly reverse its original journal.');
  }
  for (const line of draft.lines) {
    if (!line.partyId) continue;
    const account = book.accounts.find(item => item.id === line.accountId)!;
    const party = book.parties.find(item => item.id === line.partyId);
    const doc = book.documents.find(item => item.id === line.documentId);
    if (!party || party.kind !== (account.control === 'receivable' ? 'customer' : 'supplier')) throw new Error('Contact does not match the control account.');
    if (!doc || doc.partyId !== party.id || doc.journalId !== draft.id || doc.status !== 'posted') throw new Error('The control entry must belong to its posted source document.');
    const documentLines = draft.lines.filter(item => item.documentId === doc.id);
    const signedAmount = sumMinor(documentLines.map(item => sumMinor([item.debit, -item.credit])));
    const expectedSign = doc.kind === 'invoice' || doc.kind === 'payment' ? 1 : -1;
    if (!Number.isSafeInteger(doc.total) || doc.total <= 0 || signedAmount !== expectedSign * doc.total || doc.date !== draft.date) throw new Error('Document total, date and control entry must agree.');
  }
  validatePaymentCash(book, draft);
  const journal = immutableJournal({ ...draft, status: 'posted' });
  return { ...book, journals: [...book.journals, journal] };
}

export function validatePaymentCash(book: BookData, journal: Journal): void {
  const payments = book.documents.filter(doc => doc.journalId === journal.id && (doc.kind === 'receipt' || doc.kind === 'payment'));
  if (!payments.length) return;
  const expected = sumMinor(payments.map(doc => doc.total * (doc.kind === 'receipt' ? 1 : -1)));
  const cashIds = new Set(book.accounts.filter(account => account.cash).map(account => account.id));
  const actual = sumMinor(journal.lines.filter(line => cashIds.has(line.accountId)).map(line => sumMinor([line.debit, -line.credit])));
  if (expected !== actual) throw new Error('Receipt or payment total must match the actual cash or bank movement.');
}

export function reverseJournal(book: BookData, id: string, date: string, reason: string, reversalId = `reversal-${id}`): BookData {
  const original = book.journals.find(item => item.id === id);
  if (!original || original.status !== 'posted') throw new Error('Select an existing posted journal to reverse.');
  if (original.reversalOf || book.journals.some(item => item.reversalOf === id)) throw new Error('This journal is already a reversal or has been reversed.');
  const documents = book.documents.filter(doc => doc.journalId === original.id);
  if (documents.some(doc => book.allocations.some(allocation => (allocation.documentId === doc.id || allocation.paymentId === doc.id) && (!allocation.voidedDate || allocation.voidedDate > date)))) throw new Error('Allocated documents require dated allocation reversal before journal reversal.');
  if (date < original.date || !reason.trim()) throw new Error('A reversal requires a reason and cannot precede its source journal.');
  const reversal: Journal = {
    id: reversalId, date, reference: `REV-${original.reference}`, memo: reason.trim(),
    status: 'draft', createdAt: new Date().toISOString(), reversalOf: id,
    lines: original.lines.map((line, index): JournalLine => ({ ...line, id: `${reversalId}-${index}`, debit: line.credit, credit: line.debit })),
  };
  if (!documents.length) return postJournal(book, reversal);
  assertOpenDate(book, reversal.date); validateJournal(reversal, book.accounts);
  if (book.journals.some(journal => journal.id === reversal.id || journal.reference === reversal.reference)) throw new Error('Reversal already exists.');
  return { ...book, journals: [...book.journals, immutableJournal({ ...reversal, status: 'posted' })],
    documents: book.documents.map(doc => documents.some(item => item.id === doc.id) ? { ...doc, status: 'void', voidedDate: date } : doc) };
}

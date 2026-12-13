import { validateChart } from './core/chart';
import { assertOpenDate, reverseJournal } from './core/journal';
import { accountLedger } from './core/reports';
import { businessDate, positiveMinor, sumMinor } from './core/money';
import type { Account, Allocation, BookData, Document, Journal, Party } from './core/types';
import type { DocumentDraft, JournalDraft, Reconciliation } from './ui/types';
import type { BookSnapshot } from './repository';
import { postDocument as postCoreDocument } from './core/subledgers';

export const newId = () => crypto.randomUUID();
export function prepareJournal(draft: JournalDraft): Journal {
  const id = newId();
  return { ...draft, id, status: 'posted', createdAt: new Date().toISOString(), lines: draft.lines.map(line => ({ ...line, id: newId() })) };
}
export function saveAccount(book: BookData, account: Account): BookData {
  const original = book.accounts.find(item => item.id === account.id);
  const used = book.journals.some(journal => journal.lines.some(line => line.accountId === account.id));
  if (original && used && ['type', 'parentId', 'control', 'cash', 'posting', 'cashFlowCategory', 'legacyAccountId'].some(key => original[key as keyof Account] !== account[key as keyof Account])) {
    throw new Error('The classification of a used account cannot change. Create another account and post a correction instead.');
  }
  if (original?.control && (!account.active || account.control !== original.control)) throw new Error('A control account must remain active.');
  if (!account.active && book.accounts.some(item => item.parentId === account.id && item.active)) throw new Error('Deactivate the child accounts first.');
  const accounts = original ? book.accounts.map(item => item.id === account.id ? account : item) : [...book.accounts, account];
  validateChart(accounts);
  return { ...book, accounts };
}
export function deleteAccount(book: BookData, accountId: string): BookData {
  const account = book.accounts.find(item => item.id === accountId);
  if (!account || account.control || book.accounts.some(item => item.parentId === accountId)
    || book.journals.some(item => item.lines.some(line => line.accountId === accountId))) throw new Error('This account has history, child accounts or a system purpose. Deactivate it instead.');
  return { ...book, accounts: book.accounts.filter(item => item.id !== accountId) };
}
export function saveParty(book: BookData, party: Party): BookData {
  if (!party.id || !party.name.trim() || !party.code.trim() || !['customer', 'supplier'].includes(party.kind)) throw new Error('Enter a contact name, unique code and valid type.');
  if (book.parties.some(item => item.id !== party.id && item.code === party.code)) throw new Error('Contact codes must be unique.');
  const original = book.parties.find(item => item.id === party.id);
  if (original && original.kind !== party.kind && book.documents.some(item => item.partyId === party.id)) throw new Error('A contact with financial history cannot change type.');
  return { ...book, parties: original ? book.parties.map(item => item.id === party.id ? party : item) : [...book.parties, party] };
}
export function prepareDocument(book: BookData, draft: DocumentDraft): { journal: Journal; document: Document } {
  positiveMinor(draft.total); businessDate(draft.date);
  if (draft.dueDate && (businessDate(draft.dueDate) < draft.date)) throw new Error('The due date cannot be earlier than the document date.');
  if (!draft.reference.trim() || !draft.description.trim()) throw new Error('Enter a document reference and description.');
  const customer = draft.kind === 'invoice' || draft.kind === 'receipt';
  const party = book.parties.find(item => item.id === draft.partyId);
  if (!party || party.kind !== (customer ? 'customer' : 'supplier')) throw new Error('Select a contact that matches this document.');
  const control = book.accounts.find(item => item.control === (customer ? 'receivable' : 'payable') && item.active);
  const other = book.accounts.find(item => item.id === draft.accountId && item.active && item.posting && !item.control);
  const cash = draft.kind === 'receipt' || draft.kind === 'payment';
  if (!control || !other || (cash && !other.cash) || (draft.kind === 'invoice' && other.type !== 'income') || (draft.kind === 'bill' && !['expense', 'asset'].includes(other.type))) throw new Error('Select an appropriate posting account for this document.');
  const journalId = newId(), documentId = newId();
  const document: Document = { id: documentId, kind: draft.kind, partyId: draft.partyId, date: draft.date, dueDate: draft.dueDate, reference: draft.reference.trim(), total: draft.total, journalId, status: 'posted' };
  const controlDebit = draft.kind === 'invoice' || draft.kind === 'payment';
  const journal: Journal = { id: journalId, date: draft.date, reference: draft.reference.trim(), memo: draft.description.trim(), createdAt: new Date().toISOString(), status: 'posted', lines: [
    { id: newId(), accountId: control.id, debit: controlDebit ? draft.total : 0, credit: controlDebit ? 0 : draft.total, partyId: party.id, documentId },
    { id: newId(), accountId: other.id, debit: controlDebit ? 0 : draft.total, credit: controlDebit ? draft.total : 0 },
  ] };
  return { journal, document };
}
export function postDocument(book: BookData, prepared: ReturnType<typeof prepareDocument>): BookData {
  return postCoreDocument(book, prepared.document, prepared.journal);
}
export function reconcile(book: BookSnapshot, entry: Reconciliation): BookSnapshot {
  businessDate(entry.from); businessDate(entry.to);
  assertOpenDate(book, entry.to);
  if (entry.to < entry.from) throw new Error('The reconciliation end must follow the start date.');
  const account = book.accounts.find(item => item.id === entry.accountId);
  if (!account?.cash || !account.active || !Number.isSafeInteger(entry.opening) || !Number.isSafeInteger(entry.closing)) throw new Error('Choose an active cash/bank account and exact statement balances.');
  if (new Set(entry.lineIds).size !== entry.lineIds.length) throw new Error('Select unique statement transactions.');
  if (book.reconciliations.some(item => item.accountId === entry.accountId && item.to >= entry.from && item.from <= entry.to)) throw new Error('This statement period has already been reconciled.');
  const prior = book.reconciliations.filter(item => item.accountId === entry.accountId).sort((a, b) => a.to.localeCompare(b.to)).at(-1);
  if (prior && prior.closing !== entry.opening) throw new Error('The statement opening must agree with the previous reconciliation closing.');
  if (prior) {
    const next = new Date(`${prior.to}T00:00:00Z`); next.setUTCDate(next.getUTCDate() + 1);
    if (entry.from !== next.toISOString().slice(0, 10)) throw new Error('Continue from the day after the last reconciled statement.');
  }
  if (!prior && accountLedger(book, entry.accountId, { from: entry.from, to: entry.to }).opening !== entry.opening) throw new Error('The first statement opening must agree with the recorded opening ledger balance.');
  const lines = book.journals.filter(item => item.status === 'posted' && item.date >= entry.from && item.date <= entry.to).flatMap(item => item.lines.filter(line => line.accountId === entry.accountId));
  const selected = lines.filter(line => entry.lineIds.includes(line.id));
  if (selected.length !== entry.lineIds.length) throw new Error('Only posted movements within this statement can be reconciled.');
  const already = new Set(book.reconciliations.flatMap(item => item.lineIds));
  if (selected.some(line => already.has(line.id))) throw new Error('A selected movement has already been reconciled.');
  if (sumMinor([entry.opening, ...selected.map(line => sumMinor([line.debit, -line.credit]))]) !== entry.closing) throw new Error('The cleared balance must equal the statement closing balance.');
  return { ...book, reconciliations: [...book.reconciliations, entry] };
}
export function lockBook(book: BookSnapshot, date: string): BookSnapshot {
  businessDate(date);
  if (book.lockedThrough && date < book.lockedThrough) throw new Error('A closed period cannot be reopened through this form.');
  if (date > new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())) throw new Error('Future financial periods cannot be closed.');
  return { ...book, lockDate: date, lockedThrough: date };
}
export function reverseBook(book: BookSnapshot, id: string, date: string, reason: string, reversalId: string) {
  assertOpenDate(book, date);
  const reconciled = new Set(book.reconciliations.flatMap(item => item.lineIds));
  const source = book.journals.find(item => item.id === id);
  if (source?.lines.some(line => reconciled.has(line.id) || book.reconciliations.some(item => item.accountId === line.accountId && source.date < item.from))) throw new Error('This journal supports a reconciliation or its opening balance. It cannot be reversed.');
  return { ...book, ...reverseJournal(book, id, date, reason, reversalId) };
}
export function prepareAllocation(input: Omit<Allocation, 'id'>): Allocation { return { ...input, id: newId() }; }

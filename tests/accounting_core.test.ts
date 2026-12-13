import { describe, expect, it, vi } from 'vitest';
import { accountLedger, allocatePayment, assertBook, balanceSheet, businessDate, cashFlow, emptyBook, equityChanges, parseMoney, partyStatement, postDocument, postJournal, postingBusinessToday, profitAndLoss, reconcileControls, reverseAllocation, reverseJournal, settlement, sumMinor, trialBalance, validateChart, validateJournal } from '../src/accounting/core';
import type { BookData, Document, Journal } from '../src/accounting/core';

const line = (id: string, accountId: string, debit = 0, credit = 0) => ({ id, accountId, debit, credit });
const journal = (id: string, debitAccount: string, creditAccount: string, amount: number, date = '2026-07-01'): Journal => ({
  id, date, reference: id, memo: `Transaction ${id}`, status: 'draft', createdAt: `${date}T10:00:00Z`,
  lines: [line(`${id}-1`, debitAccount, amount), line(`${id}-2`, creditAccount, 0, amount)],
});
function docPost(book: BookData, id: string, kind: Document['kind'], total: number, date = '2026-07-01', partyId = 'customer'): BookData {
  const customer = kind === 'invoice' || kind === 'receipt';
  const control = customer ? 'coa-1200' : 'coa-2100';
  const debitControl = kind === 'invoice' || kind === 'payment';
  const other = kind === 'invoice' ? 'coa-4100' : kind === 'bill' ? 'coa-5200' : 'coa-1110';
  const entry = journal(id, debitControl ? control : other, debitControl ? other : control, total, date);
  entry.lines = entry.lines.map(item => item.accountId === control ? { ...item, partyId, documentId: id } : item);
  return postDocument(book, { id, partyId, kind, total, date, dueDate: kind === 'invoice' ? '2026-07-15' : undefined, reference: `DOC-${id}`, journalId: id, status: 'posted' }, entry);
}
const contacts = (): BookData => ({ ...emptyBook(), parties: [{ id: 'customer', code: 'C001', name: 'Customer A', kind: 'customer' }, { id: 'customer2', code: 'C002', name: 'Customer B', kind: 'customer' }, { id: 'supplier', code: 'S001', name: 'Supplier A', kind: 'supplier' }] });

describe('double-entry accounting invariants', () => {
  it('matches database posting date boundaries in Karachi while permitting future due dates and report ranges', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-12-13T19:30:00Z'));
      expect(postingBusinessToday()).toBe('2026-12-14');
      expect(() => postJournal(emptyBook(), journal('today', 'coa-1110', 'coa-4100', 100, '2026-12-14'))).not.toThrow();
      expect(() => postJournal(emptyBook(), journal('future', 'coa-1110', 'coa-4100', 100, '2026-12-15'))).toThrow(/Asia\/Karachi/);
      expect(() => postJournal(emptyBook(), journal('ancient', 'coa-1110', 'coa-4100', 100, '1899-12-31'))).toThrow(/1900/);
      expect(() => postJournal(emptyBook(), journal('oldest', 'coa-1110', 'coa-4100', 100, '1900-01-01'))).not.toThrow();
      const future = { ...emptyBook(), journals: [{ ...journal('future-restore', 'coa-1110', 'coa-4100', 100, '2026-12-15'), status: 'posted' as const }] };
      expect(() => assertBook(future)).toThrow(/Asia\/Karachi/);
      expect(businessDate('2027-01-31')).toBe('2027-01-31');
      expect(() => profitAndLoss(emptyBook(), { from: '2027-01-01', to: '2027-12-31' })).not.toThrow();
      let book = docPost(contacts(), 'future-due', 'invoice', 100);
      book = { ...book, documents: book.documents.map(doc => ({ ...doc, dueDate: '2027-01-31' })) };
      expect(() => assertBook(book)).not.toThrow();
    } finally { vi.useRealTimers(); }
  });
  it('separates owner capital/drawings from income and reconciles the accounting equation', () => {
    let book = emptyBook();
    for (const entry of [journal('capital', 'coa-1110', 'coa-3100', 100000), journal('sale', 'coa-1110', 'coa-4100', 50000, '2026-07-02'), journal('cost', 'coa-5200', 'coa-1110', 20000, '2026-07-03'), journal('drawing', 'coa-3200', 'coa-1110', 10000, '2026-07-04')]) book = postJournal(book, entry);
    expect(profitAndLoss(book)).toMatchObject({ totalIncome: 50000, totalExpenses: 20000, netProfit: 30000 });
    expect(balanceSheet(book)).toMatchObject({ totalAssets: 120000, totalEquity: 120000, retainedEarnings: 30000, difference: 0 });
    expect(trialBalance(book)).toMatchObject({ balanced: true, debit: 150000, credit: 150000 });
    expect(cashFlow(book)).toMatchObject({ operating: 30000, financing: 90000, closing: 120000, netChange: 120000, complete: true });
    expect(equityChanges(book)).toMatchObject({ opening: 0, contributions: 100000, drawings: 10000, profit: 30000, closing: 120000, balanced: true });
    expect(equityChanges(book, { from: '2026-07-03' })).toMatchObject({ opening: 150000, contributions: 0, drawings: 10000, profit: -20000, closing: 120000, balanced: true });
    expect(() => assertBook(book)).not.toThrow();
  });

  it('computes business-date ordered running balances and opening balances for filtered ledgers', () => {
    let book = emptyBook();
    book = postJournal(book, journal('late', 'coa-1110', 'coa-4100', 3000, '2026-07-03'));
    book = postJournal(book, journal('early', 'coa-1110', 'coa-3100', 10000, '2026-07-01'));
    book = postJournal(book, journal('middle', 'coa-5200', 'coa-1110', 2000, '2026-07-02'));
    const ledger = accountLedger(book, 'coa-1110', { from: '2026-07-02', to: '2026-07-03' });
    expect(ledger).toMatchObject({ opening: 10000, closing: 11000, debit: 3000, credit: 2000 });
    expect(ledger.rows.map(item => item.balance)).toEqual([8000, 11000]);
    expect(accountLedger(book, 'coa-1000').closing).toBe(11000);
    expect(() => accountLedger(book, 'coa-1110', { from: '2026-08-01', to: '2026-07-01' })).toThrow();
  });

  it('rejects unbalanced, fractional, two-sided, inactive and hierarchy-invalid postings', () => {
    const book = emptyBook(), bad = journal('bad', 'coa-1110', 'coa-4100', 100);
    bad.lines[0].debit = 99;
    expect(() => postJournal(book, bad)).toThrow(/balance/);
    bad.lines[0].debit = 0.1; expect(() => postJournal(book, bad)).toThrow(/integer/);
    bad.lines[0].debit = 100; bad.lines[0].credit = 100; expect(() => postJournal(book, bad)).toThrow(/exactly one/);
    const duplicate = book.accounts.map(item => ({ ...item })); duplicate[1].code = duplicate[0].code;
    expect(() => validateChart(duplicate)).toThrow(/unique/);
    const duplicateControl = [...book.accounts, { ...book.accounts.find(item => item.control === 'receivable')!, id: 'other-control', code: '1299' }];
    expect(() => validateChart(duplicateControl)).toThrow(/one receivables control/);
    const cycle = book.accounts.map(item => ({ ...item })); cycle[0].parentId = 'coa-1100';
    expect(() => validateChart(cycle)).toThrow(/hierarchy/);
    const inactive = { ...book, accounts: book.accounts.map(item => item.id === 'coa-1110' ? { ...item, active: false } : item) };
    expect(() => postJournal(inactive, journal('new', 'coa-1110', 'coa-4100', 100))).toThrow(/active/);
  });

  it('retains history when a used account is deactivated and prevents mutation through posting input', () => {
    const entry = journal('immutable', 'coa-1110', 'coa-4100', 100);
    const book = postJournal(emptyBook(), entry); entry.lines[0].debit = 900;
    expect(book.journals[0].lines[0].debit).toBe(100);
    expect(Object.isFrozen(book.journals[0])).toBe(true); expect(Object.isFrozen(book.journals[0].lines)).toBe(true);
    const inactive = { ...book, accounts: book.accounts.map(item => item.id === 'coa-1110' ? { ...item, active: false } : item) };
    expect(trialBalance(inactive).balanced).toBe(true); expect(() => assertBook(inactive)).not.toThrow();
  });

  it('uses exact decimal parsing and refuses aggregate overflow', () => {
    expect(parseMoney('0.29')).toBe(29); expect(parseMoney('90,071,992,547,409.91')).toBe(Number.MAX_SAFE_INTEGER);
    expect(() => parseMoney('1.001')).toThrow(); expect(() => sumMinor([Number.MAX_SAFE_INTEGER, 1])).toThrow(/precision/);
    expect(sumMinor([Number.MAX_SAFE_INTEGER, 1, -1])).toBe(Number.MAX_SAFE_INTEGER);
    const overflow = journal('overflow', 'coa-1110', 'coa-4100', Number.MAX_SAFE_INTEGER);
    overflow.lines.push(line('extra-d', 'coa-1110', 1), line('extra-c', 'coa-4100', 0, 1));
    expect(() => validateJournal(overflow, emptyBook().accounts)).toThrow(/precision/);
  });

  it('corrects by dated reversal and respects locked periods and duplicate identities', () => {
    const source = postJournal(emptyBook(), journal('source', 'coa-1110', 'coa-4100', 100));
    const reversed = reverseJournal(source, 'source', '2026-07-02', 'Wrong amount');
    expect(reversed.journals).toHaveLength(2); expect(source.journals).toHaveLength(1);
    expect(profitAndLoss(reversed, { to: '2026-07-01' }).netProfit).toBe(100);
    expect(profitAndLoss(reversed).netProfit).toBe(0);
    expect(() => reverseJournal(reversed, 'source', '2026-07-03', 'Again')).toThrow(/already/);
    expect(() => postJournal(source, source.journals[0])).toThrow(/already/);
    expect(() => postJournal({ ...source, lockDate: '2026-07-31' }, journal('locked', 'coa-1110', 'coa-4100', 100))).toThrow(/locked/);
    expect(() => assertBook(reversed)).not.toThrow();
  });

  it('labels mixed noncash funding as incomplete instead of inventing cash flow allocations', () => {
    const mixed: Journal = { ...journal('mixed', 'coa-1510', 'coa-1110', 1000), lines: [line('equipment', 'coa-1510', 1000), line('loan', 'coa-2300', 0, 800), line('cash', 'coa-1110', 0, 200)] };
    expect(cashFlow(postJournal(emptyBook(), mixed))).toMatchObject({ investing: 0, financing: 0, unclassified: -200, complete: false, difference: 0 });
  });
});

describe('subsidiary ledgers and settlement', () => {
  it('requires a contact and document for control postings and validates document totals', () => {
    expect(() => postJournal(contacts(), journal('manual-ar', 'coa-1200', 'coa-4100', 100))).toThrow(/contact and source document/);
    const valid = docPost(contacts(), 'invoice', 'invoice', 1000);
    expect(reconcileControls(valid).every(item => item.balanced)).toBe(true);
    expect(() => assertBook({ ...valid, documents: valid.documents.map(item => ({ ...item, total: 999 })) })).toThrow(/total/);
    const badReceipt = journal('fake-receipt', 'coa-5200', 'coa-1200', 100);
    badReceipt.lines[1] = { ...badReceipt.lines[1], partyId: 'customer', documentId: 'fake-receipt' };
    expect(() => postDocument(contacts(), { id: 'fake-receipt', reference: 'FAKE', date: '2026-07-01', partyId: 'customer', kind: 'receipt', total: 100, journalId: 'fake-receipt', status: 'posted' }, badReceipt)).toThrow(/cash or bank/);
  });

  it('tracks partial payments, due status and unallocated credit without duplicate cash posting', () => {
    let book = docPost(contacts(), 'invoice', 'invoice', 1000);
    book = docPost(book, 'receipt', 'receipt', 400, '2026-07-02');
    const before = book.journals.length;
    book = allocatePayment(book, { id: 'allocation', documentId: 'invoice', paymentId: 'receipt', amount: 400, date: '2026-07-03' });
    expect(book.journals).toHaveLength(before);
    expect(settlement(book, 'invoice', '2026-07-02')).toMatchObject({ outstanding: 1000, paid: 0, status: 'unpaid' });
    expect(settlement(book, 'invoice', '2026-07-20')).toMatchObject({ outstanding: 600, paid: 400, status: 'partial', overdue: true });
    expect(partyStatement(book, 'customer')).toMatchObject({ closing: 600, outstanding: 600, unallocated: 0 });
    expect(accountLedger(book, 'coa-1110').closing).toBe(400);
    expect(() => allocatePayment(book, { id: 'over', documentId: 'invoice', paymentId: 'receipt', amount: 1, date: '2026-07-04' })).toThrow(/exceeds/);
    expect(() => reverseJournal(book, 'invoice', '2026-07-04', 'Wrong')).toThrow(/Allocated/);
    expect(() => assertBook(book)).not.toThrow();
  });

  it('keeps customer advances and supplier advances separate on the balance sheet', () => {
    let book = docPost(contacts(), 'invoice', 'invoice', 1000);
    book = docPost(book, 'advance', 'receipt', 500, '2026-07-02', 'customer2');
    book = docPost(book, 'supplier-advance', 'payment', 200, '2026-07-02', 'supplier');
    const sheet = balanceSheet(book);
    expect(sheet.assets.find(item => item.account.code === '1200')?.amount).toBe(1000);
    expect(sheet.assets.find(item => item.account.code === '1450')?.amount).toBe(200);
    expect(sheet.liabilities.find(item => item.account.code === '2400')?.amount).toBe(500);
    expect(sheet.liabilities.find(item => item.account.code === '2100')?.amount).toBe(0);
    expect(sheet.balanced).toBe(true); expect(trialBalance(book).rows.find(item => item.account.code === '1200')?.balance).toBe(500);
  });

  it('preserves historical invoice outstanding and control reconciliation before a later reversal', () => {
    const original = docPost(contacts(), 'invoice', 'invoice', 1000);
    const reversed = reverseJournal(original, 'invoice', '2026-07-02', 'Wrong customer');
    expect(settlement(reversed, 'invoice', '2026-07-01')).toMatchObject({ outstanding: 1000, status: 'unpaid' });
    expect(settlement(reversed, 'invoice', '2026-07-02')).toMatchObject({ outstanding: 0, status: 'void' });
    expect(partyStatement(reversed, 'customer', { to: '2026-07-01' }).closing).toBe(1000);
    expect(partyStatement(reversed, 'customer').closing).toBe(0);
    expect(reconcileControls(reversed, '2026-07-01').every(item => item.balanced)).toBe(true);
    expect(reconcileControls(reversed).every(item => item.balanced)).toBe(true);
    expect(() => assertBook(reversed)).not.toThrow();
  });

  it('reverses allocations by business date while preserving settlement history and releasing payment funds', () => {
    let book = docPost(contacts(), 'invoice', 'invoice', 1000);
    book = docPost(book, 'receipt', 'receipt', 400, '2026-07-02');
    book = allocatePayment(book, { id: 'allocation', documentId: 'invoice', paymentId: 'receipt', amount: 400, date: '2026-07-02' });
    const reversed = reverseAllocation(book, 'allocation', '2026-07-04', 'Applied to the wrong invoice');
    expect(book.allocations[0].voidedDate).toBeUndefined(); expect(reversed.allocations).toHaveLength(1);
    expect(settlement(reversed, 'invoice', '2026-07-03')).toMatchObject({ paid: 400, outstanding: 600 });
    expect(settlement(reversed, 'invoice', '2026-07-04')).toMatchObject({ paid: 0, outstanding: 1000 });
    expect(partyStatement(reversed, 'customer')).toMatchObject({ closing: 600, outstanding: 1000, unallocated: 400 });
    expect(() => reverseAllocation(reversed, 'allocation', '2026-07-05', 'Again')).toThrow(/already/);
    expect(() => reverseAllocation(book, 'allocation', '2026-07-01', 'Wrong')).toThrow(/precede/);
    expect(() => reverseAllocation({ ...book, lockDate: '2026-07-31' }, 'allocation', '2026-07-04', 'Wrong')).toThrow(/locked/);
    expect(() => allocatePayment(reversed, { id: 'backdated', documentId: 'invoice', paymentId: 'receipt', amount: 400, date: '2026-07-03' })).toThrow(/business date/);
    const replacement = allocatePayment(reversed, { id: 'replacement', documentId: 'invoice', paymentId: 'receipt', amount: 400, date: '2026-07-04' });
    expect(settlement(replacement, 'invoice').outstanding).toBe(600);
    expect(() => assertBook(replacement)).not.toThrow();
  });

  it('allows correction of formerly allocated documents only after dated allocation reversal', () => {
    let book = docPost(contacts(), 'invoice', 'invoice', 1000);
    book = docPost(book, 'receipt', 'receipt', 1000, '2026-07-02');
    book = allocatePayment(book, { id: 'allocation', documentId: 'invoice', paymentId: 'receipt', amount: 1000, date: '2026-07-02' });
    book = reverseAllocation(book, 'allocation', '2026-07-04', 'Mistaken payment');
    expect(() => reverseJournal(book, 'receipt', '2026-07-03', 'Wrong')).toThrow(/Allocated/);
    const corrected = reverseJournal(book, 'receipt', '2026-07-04', 'Wrong');
    expect(settlement(corrected, 'invoice', '2026-07-03').outstanding).toBe(0);
    expect(settlement(corrected, 'invoice', '2026-07-04').outstanding).toBe(1000);
    expect(partyStatement(corrected, 'customer').closing).toBe(1000);
    expect(() => assertBook(corrected)).not.toThrow();
  });

  it('classifies supplier payments by their allocated bill purpose and leaves unknown advances unclassified', () => {
    const equipment = journal('equipment-bill', 'coa-1510', 'coa-2100', 1000);
    equipment.lines[1] = { ...equipment.lines[1], partyId: 'supplier', documentId: 'equipment-bill' };
    let book = postDocument(contacts(), { id: 'equipment-bill', partyId: 'supplier', kind: 'bill', date: '2026-07-01', reference: 'EQUIPMENT-BILL', total: 1000, journalId: 'equipment-bill', status: 'posted' }, equipment);
    book = docPost(book, 'equipment-payment', 'payment', 1000, '2026-07-02', 'supplier');
    expect(cashFlow(book)).toMatchObject({ operating: 0, investing: 0, unclassified: -1000, complete: false });
    book = allocatePayment(book, { id: 'equipment-allocation', documentId: 'equipment-bill', paymentId: 'equipment-payment', amount: 1000, date: '2026-07-03' });
    expect(cashFlow(book, { to: '2026-07-02' })).toMatchObject({ unclassified: -1000, complete: false });
    expect(cashFlow(book)).toMatchObject({ operating: 0, investing: -1000, unclassified: 0, complete: true });
  });
});

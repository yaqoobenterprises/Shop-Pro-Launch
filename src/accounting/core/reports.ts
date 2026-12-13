import { validateChart } from './chart';
import { validateJournal } from './journal';
import { allocationActiveAt } from './allocations';
import { businessDate, sumMinor } from './money';
import type { Account, AccountLedger, BalanceSheet, BookData, CashFlow, DateRange, EquityChanges, Journal, LedgerRow, ProfitAndLoss, StatementRow, TrialBalance } from './types';

export const naturalSign = (account: Account): 1 | -1 => account.type === 'asset' || account.type === 'expense' ? 1 : -1;

export function checkRange(range: DateRange): void {
  if (range.from) businessDate(range.from);
  if (range.to) businessDate(range.to);
  if (range.from && range.to && range.from > range.to) throw new Error('The start date must precede the end date.');
}

export function postedJournals(book: BookData, range: DateRange = {}): Journal[] {
  checkRange(range); validateChart(book.accounts);
  const selected = book.journals.filter(item => item.status === 'posted' && (!range.to || item.date <= range.to) && (!range.from || item.date >= range.from));
  for (const journal of selected) validateJournal(journal, book.accounts, { allowInactive: true, skipChart: true });
  return selected.sort((a, b) => a.date.localeCompare(b.date) || Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id));
}

function accountBalances(book: BookData, range: DateRange = {}): Map<string, number> {
  const grouped = new Map<string, number[]>();
  for (const journal of postedJournals(book, range)) {
    for (const line of journal.lines) {
      const amounts = grouped.get(line.accountId) ?? [];
      amounts.push(sumMinor([line.debit, -line.credit])); grouped.set(line.accountId, amounts);
    }
  }
  return new Map([...grouped].map(([id, amounts]) => [id, sumMinor(amounts)]));
}

export function trialBalance(book: BookData, asOf?: string): TrialBalance {
  const balances = accountBalances(book, { to: asOf });
  const rows = book.accounts.filter(item => item.posting).sort((a, b) => a.code.localeCompare(b.code)).map(account => {
    const raw = balances.get(account.id) ?? 0;
    return { account, debit: Math.max(raw, 0), credit: Math.max(-raw, 0), balance: raw * naturalSign(account) };
  });
  const debit = sumMinor(rows.map(row => row.debit)), credit = sumMinor(rows.map(row => row.credit));
  return { rows, debit, credit, difference: sumMinor([debit, -credit]), balanced: debit === credit };
}

export function accountLedger(book: BookData, accountId: string, range: DateRange = {}): AccountLedger {
  checkRange(range);
  const account = book.accounts.find(item => item.id === accountId);
  if (!account) throw new Error('Account does not exist.');
  const descendants = new Set([accountId]);
  if (!account.posting) {
    for (let count = -1; count !== descendants.size;) {
      count = descendants.size;
      for (const item of book.accounts) if (item.parentId && descendants.has(item.parentId)) descendants.add(item.id);
    }
  }
  let opening = 0, balance = 0;
  const rows: LedgerRow[] = [];
  for (const journal of postedJournals(book, { to: range.to })) {
    for (const line of journal.lines) {
      if (!descendants.has(line.accountId)) continue;
      const change = sumMinor([line.debit, -line.credit]) * naturalSign(account);
      balance = sumMinor([balance, change]);
      if (range.from && journal.date < range.from) { opening = balance; continue; }
      rows.push({ journalId: journal.id, lineId: line.id, date: journal.date, reference: journal.reference,
        memo: line.description || journal.memo, debit: line.debit, credit: line.credit, balance,
        partyId: line.partyId, documentId: line.documentId, sourceId: journal.sourceId });
    }
  }
  return { account, opening, debit: sumMinor(rows.map(row => row.debit)), credit: sumMinor(rows.map(row => row.credit)), closing: balance, rows };
}

export function profitAndLoss(book: BookData, range: DateRange = {}): ProfitAndLoss {
  const balances = accountBalances(book, range);
  const select = (type: Account['type']): StatementRow[] => book.accounts.filter(item => item.posting && item.type === type)
    .sort((a, b) => a.code.localeCompare(b.code)).map(account => ({ account, amount: (balances.get(account.id) ?? 0) * naturalSign(account) }));
  const income = select('income'), expenses = select('expense');
  const totalIncome = sumMinor(income.map(row => row.amount)), totalExpenses = sumMinor(expenses.map(row => row.amount));
  return { income, expenses, totalIncome, totalExpenses, netProfit: sumMinor([totalIncome, -totalExpenses]) };
}

export function balanceSheet(book: BookData, asOf?: string): BalanceSheet {
  const balances = accountBalances(book, { to: asOf });
  const select = (type: Account['type']): StatementRow[] => book.accounts.filter(item => item.posting && item.type === type)
    .sort((a, b) => a.code.localeCompare(b.code)).map(account => ({ account, amount: (balances.get(account.id) ?? 0) * naturalSign(account) }));
  const assets = select('asset'), liabilities = select('liability'), equity = select('equity');
  // Present credit customers and debit suppliers separately. Do not net unrelated contacts.
  const partyBalances = new Map<string, number[]>();
  const controls = new Map(book.accounts.filter(item => item.control).map(item => [item.id, item]));
  for (const journal of postedJournals(book, { to: asOf })) for (const line of journal.lines) {
    const control = controls.get(line.accountId);
    if (!control || !line.partyId) continue;
    const key = `${control.id}:${line.partyId}`;
    const amounts = partyBalances.get(key) ?? [];
    amounts.push(sumMinor([line.debit, -line.credit]) * naturalSign(control)); partyBalances.set(key, amounts);
  }
  const addPresentation = (rows: StatementRow[], code: string, name: string, type: Account['type'], adjustment: number) => {
    if (!adjustment) return;
    const existing = rows.find(row => row.account.code === code);
    if (existing) { existing.amount = sumMinor([existing.amount, adjustment]); existing.presentationAdjustment = adjustment; }
    else rows.push({ account: { id: `presentation-${code}`, code, name, type, posting: true, active: true, cash: false }, amount: adjustment, presentationAdjustment: adjustment });
  };
  for (const control of controls.values()) {
    const advance = sumMinor([...partyBalances].filter(([key]) => key.startsWith(`${control.id}:`)).map(([, amounts]) => Math.max(-sumMinor(amounts), 0)));
    const controlRow = (control.control === 'receivable' ? assets : liabilities).find(row => row.account.id === control.id);
    if (controlRow && advance) { controlRow.amount = sumMinor([controlRow.amount, advance]); controlRow.presentationAdjustment = advance; }
    addPresentation(control.control === 'receivable' ? liabilities : assets, control.control === 'receivable' ? '2400' : '1450', control.control === 'receivable' ? 'Customer advances' : 'Supplier advances', control.control === 'receivable' ? 'liability' : 'asset', advance);
  }
  const retainedEarnings = profitAndLoss(book, { to: asOf }).netProfit;
  const totalAssets = sumMinor(assets.map(row => row.amount)), totalLiabilities = sumMinor(liabilities.map(row => row.amount));
  const totalEquity = sumMinor([...equity.map(row => row.amount), retainedEarnings]);
  const difference = sumMinor([totalAssets, -totalLiabilities, -totalEquity]);
  return { assets, liabilities, equity, totalAssets, totalLiabilities, totalEquity, retainedEarnings, difference, balanced: difference === 0 };
}

/** Cash movement classification. Mixed funding journals stay visibly unclassified. */
export function cashFlow(book: BookData, range: DateRange = {}): CashFlow {
  checkRange(range);
  const accounts = new Map(book.accounts.map(item => [item.id, item]));
  const totals: Record<'operating' | 'investing' | 'financing' | 'unclassified', number[]> = { operating: [], investing: [], financing: [], unclassified: [] };
  let incomplete = false;
  const push = (category: Account['cashFlowCategory'], amount: number) => {
    if (!amount) return;
    if (category) totals[category].push(amount);
    else { totals.unclassified.push(amount); incomplete = true; }
  };
  for (const journal of postedJournals(book, range)) {
    const cashLines = journal.lines.filter(line => accounts.get(line.accountId)?.cash);
    const change = sumMinor(cashLines.map(line => sumMinor([line.debit, -line.credit])));
    if (!cashLines.length || change === 0) continue;
    const payments = book.documents.filter(doc => doc.journalId === (journal.reversalOf || journal.id) && (doc.kind === 'receipt' || doc.kind === 'payment'));
    if (payments.length) {
      const direction = journal.reversalOf ? -1 : 1;
      for (const payment of payments) {
        const sign = (payment.kind === 'receipt' ? 1 : -1) * direction;
        const allocations = book.allocations.filter(allocation => allocation.paymentId === payment.id && allocationActiveAt(allocation, range.to));
        for (const allocation of allocations) {
          const sourceDocument = book.documents.find(doc => doc.id === allocation.documentId);
          const sourceJournal = book.journals.find(item => item.id === sourceDocument?.journalId);
          const categories = new Set(sourceJournal?.lines.filter(line => !accounts.get(line.accountId)?.control && !accounts.get(line.accountId)?.cash).map(line => accounts.get(line.accountId)?.cashFlowCategory));
          push(categories.size === 1 ? [...categories][0] : undefined, allocation.amount * sign);
        }
        const unallocated = sumMinor([payment.total, -sumMinor(allocations.map(allocation => allocation.amount))]);
        // An unallocated supplier advance may fund operating costs or equipment; do not guess.
        push(payment.kind === 'receipt' ? 'operating' : undefined, unallocated * sign);
      }
      continue;
    }
    const counterparts = journal.lines.filter(line => !accounts.get(line.accountId)?.cash);
    const classifications = new Set(counterparts.map(line => accounts.get(line.accountId)?.cashFlowCategory));
    const category = classifications.size === 1 ? [...classifications][0] : undefined;
    push(category, change);
  }
  const cashAccounts = book.accounts.filter(item => item.cash);
  const opening = sumMinor(cashAccounts.map(item => accountLedger(book, item.id, range).opening));
  const closing = sumMinor(cashAccounts.map(item => accountLedger(book, item.id, range).closing));
  const operating = sumMinor(totals.operating), investing = sumMinor(totals.investing), financing = sumMinor(totals.financing), unclassified = sumMinor(totals.unclassified);
  const netChange = sumMinor([closing, -opening]);
  const difference = sumMinor([netChange, -operating, -investing, -financing, -unclassified]);
  return { opening, closing, operating, investing, financing, netChange, unclassified, difference, complete: !incomplete && difference === 0 };
}

/** Statement of changes in sole proprietor equity; owner withdrawals never reduce profit. */
export function equityChanges(book: BookData, range: DateRange = {}): EquityChanges {
  checkRange(range);
  const ledgers = book.accounts.filter(account => account.posting && ['equity', 'income', 'expense'].includes(account.type)).map(account => ({ account, ledger: accountLedger(book, account.id, range) }));
  const opening = sumMinor(ledgers.map(({ account, ledger }) => ledger.opening * (account.type === 'expense' ? -1 : 1)));
  const movements = ledgers.filter(({ account }) => account.type === 'equity').map(({ account, ledger }) => ({ account, amount: sumMinor([ledger.closing, -ledger.opening]) }));
  const contributions = sumMinor(movements.filter(({ account }) => account.code === '3100').map(item => item.amount));
  const drawings = -sumMinor(movements.filter(({ account }) => account.code === '3200').map(item => item.amount));
  const otherMovements = sumMinor(movements.filter(({ account }) => !['3100', '3200'].includes(account.code)).map(item => item.amount));
  const profit = profitAndLoss(book, range).netProfit, closing = balanceSheet(book, range.to).totalEquity;
  const difference = sumMinor([closing, -opening, -contributions, drawings, -otherMovements, -profit]);
  return { opening, contributions, drawings, otherMovements, profit, closing, difference, balanced: difference === 0 };
}

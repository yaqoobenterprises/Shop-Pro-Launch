/** All amounts are integer PKR minor units (paisa). Dates are business dates. */
export type AccountType = 'asset' | 'liability' | 'equity' | 'income' | 'expense';
export type CashFlowCategory = 'operating' | 'investing' | 'financing';
export interface Account {
  id: string; code: string; name: string; type: AccountType;
  parentId?: string; control?: 'receivable' | 'payable';
  posting: boolean; active: boolean; cash: boolean;
  cashFlowCategory?: CashFlowCategory; legacyAccountId?: string;
  /** Explicitly retained historical classification whose economic purpose still needs review. */
  reviewRequired?: boolean;
}
export interface JournalLine {
  id: string; accountId: string; debit: number; credit: number;
  partyId?: string; documentId?: string; description?: string;
}
export interface Journal {
  id: string; date: string; reference: string; memo: string;
  status: 'draft' | 'posted' | 'void'; createdAt: string;
  sourceId?: string; reversalOf?: string; lines: JournalLine[];
}
export interface Party {
  id: string; code: string; name: string; kind: 'customer' | 'supplier';
  email?: string; phone?: string;
}
export interface Document {
  id: string; partyId: string; kind: 'invoice' | 'bill' | 'receipt' | 'payment';
  date: string; dueDate?: string; reference: string; total: number;
  journalId: string; status: 'posted' | 'void';
  /** Business date of the reversing journal; past as-of reports remain reproducible. */
  voidedDate?: string;
}
export interface Allocation {
  id: string; documentId: string; paymentId: string; amount: number; date: string;
  voidedDate?: string; voidReason?: string;
}
export interface BookData {
  accounts: Account[]; journals: Journal[]; parties: Party[];
  documents: Document[]; allocations: Allocation[];
  /** Archived source files/rows are private data, never application assets. */
  importArchives?: ImportArchive[];
  lockDate?: string;
}
export interface ImportArchive {
  id: string; fileHash: string; fileName: string; importedAt: string;
  rows: Record<string, string>[];
}
/** Historical proposal metadata retained at migration; this is never a posted journal. */
export interface SourceDraft {
  id: string; date: string; type: string; amount: number; description: string; createdAt: string;
  status: 'unposted-review' | 'linked-active' | 'linked-voided';
  linkedSourceId?: string; pendingReview: boolean; reviewReason?: string;
}
export interface DateRange { from?: string; to?: string }
export interface LedgerRow {
  journalId: string; lineId: string; date: string; reference: string;
  memo: string; debit: number; credit: number; balance: number;
  partyId?: string; documentId?: string; sourceId?: string;
}
export interface AccountLedger {
  account: Account; opening: number; debit: number; credit: number;
  closing: number; rows: LedgerRow[];
}
export interface TrialBalanceRow { account: Account; debit: number; credit: number; balance: number }
export interface TrialBalance {
  rows: TrialBalanceRow[]; debit: number; credit: number;
  difference: number; balanced: boolean;
}
export interface StatementRow { account: Account; amount: number; presentationAdjustment?: number }
export interface ProfitAndLoss {
  income: StatementRow[]; expenses: StatementRow[];
  totalIncome: number; totalExpenses: number; netProfit: number;
}
export interface BalanceSheet {
  assets: StatementRow[]; liabilities: StatementRow[]; equity: StatementRow[];
  totalAssets: number; totalLiabilities: number; totalEquity: number;
  retainedEarnings: number; difference: number; balanced: boolean;
}
export interface CashFlow {
  operating: number; investing: number; financing: number;
  opening: number; closing: number; netChange: number; difference: number;
  /** Mixed cash/noncash journals require explicit classification before a compliant statement. */
  unclassified: number; complete: boolean;
}
export interface EquityChanges {
  opening: number; contributions: number; drawings: number; otherMovements: number;
  profit: number; closing: number; difference: number; balanced: boolean;
}
export interface Settlement {
  documentId: string; total: number; paid: number; outstanding: number;
  status: 'unpaid' | 'partial' | 'settled' | 'void'; overdue: boolean;
}
export interface PartyStatement {
  party: Party; opening: number; debit: number; credit: number; closing: number;
  rows: LedgerRow[]; documents: (Document & { settlement: Settlement })[];
  outstanding: number; unallocated: number;
}
export interface ControlReconciliation {
  accountId: string; controlBalance: number; subsidiaryBalance: number;
  documentBalance: number; difference: number; documentDifference: number; balanced: boolean;
}

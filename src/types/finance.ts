export type Minor = string;
export type FinancePayload = Record<string, unknown>;
export type FinanceCommand = 'trade' | 'payment' | 'control' | 'return' | 'reverse' | 'period' | 'bookingRefund' | 'balanceAdjust';
export interface FinanceReceipt { id: string; organizationId: string; operationId: string; number: string; kind: string; businessDate: string; totalMinor: Minor; postedAt: string }
export interface FinanceStatus { state: 'NOT_CONFIGURED' | 'SETUP' | 'ACTIVE'; cutoverDate?: string; fiscalStartMonth?: number; currency?: string; timezone?: string; source: 'CLOUD'; asOf: string; role: string }
export interface FinancePage<T> { source: 'CLOUD'; asOf: string; scope: 'PAGE'; hasMore: boolean; rows: T[] }
export interface FinanceItem { id: string; name: string; kind: 'GOODS' | 'PAPER' | 'SERVICE' | 'TONER'; unit: string; packQuantity: string; priceMinor: Minor; quantity: string; valueMinor?: Minor; lowStock: string; tonerLevel?: 'OK' | 'LOW' | 'REPLACE'; lastReplaced?: string; active: boolean; version: number }
export interface FinanceParty { id: string; name: string; customer: boolean; supplier: boolean; phone: string; termsDays: number | null; active: boolean; version: number }
export interface FinanceAccount { id: string; code: string; name: string; kind: string; payment: boolean; paymentKind?: 'CASH' | 'BANK' | 'WALLET'; active: boolean; version?: number }
export interface FinanceJob { id: string; partyId: string | null; title: string; status: 'OPEN' | 'READY' | 'DELIVERED' | 'CANCELLED'; dueDate: string | null; notes: string; version: number }
export interface FinanceDocument { id: string; number: string; kind: string; businessDate: string; dueDate: string | null; partyId: string | null; referenceId: string | null; jobId: string | null; totalMinor: Minor; outstandingMinor: Minor; reversed: boolean; createdAt: string }
export interface FinanceDocumentLine { id: string; itemId: string | null; description: string; quantity: string; rateMinor: Minor; discountMinor: Minor; totalMinor: Minor; costMinor?: Minor; enteredQuantity?: string; enteredUnit?: string; conversionFactor?: string }
export interface FinanceDocumentDetail { source: 'CLOUD'; asOf: string; complete?: boolean; partyName?: string | null; referenceNumber?: string | null; outstandingMinor?: Minor; reversed?: boolean; payments?: { accountId: string; name: string; amountMinor: Minor }[]; allocations?: { number: string; amountMinor: Minor }[]; document: Pick<FinanceDocument, 'id' | 'number' | 'kind' | 'partyId' | 'businessDate' | 'dueDate' | 'totalMinor'> & { details: FinancePayload }; lines: FinanceDocumentLine[] }
export interface FinanceStatement {
  source: 'CLOUD'; asOf: string; complete: boolean; totalRows: string; mode: 'ACCOUNT' | 'CUSTOMER' | 'SUPPLIER';
  targetId: string; name: string; lastSequence?: string; from: string; to: string; currency: 'PKR'; openingMinor: Minor; closingMinor: Minor;
  rows: { id: string; number: string; kind: string; businessDate: string; totalMinor: Minor; movementMinor: Minor; balanceMinor: Minor; reversed: boolean }[];
}
export interface FinanceBalance extends Omit<FinanceAccount, 'active' | 'version'> { balanceMinor: Minor; movementMinor: Minor }
export interface FinanceReport {
  source: 'CLOUD'; asOf: string; from: string; to: string; currency: string; profitMinor: Minor;
  trialBalance: FinanceBalance[]; provisional: boolean; uncheckedDays: string[];
  aging: { complete: boolean; rows: { id: string; number: string; name: string; kind: string; outstandingMinor: Minor; dueDate: string | null; daysOverdue: number | null }[] };
  stock: { id: string; name: string; unit: string; quantity: string; valueMinor: Minor }[];
  partyBalances: { partyId: string; name: string; code: string; balanceMinor: Minor }[];
  cashCounts: { documentId: string; accountId: string; businessDate: string; expectedMinor: Minor; countedMinor: Minor; differenceMinor: Minor }[];
  detailCompleteness?: { stock: boolean; partyBalances: boolean; cashCounts: boolean; aging: boolean; performance: boolean };
  performance?: { complete: boolean; rows: { id: string; name: string; kind: string; unit: string; quantity: string; salesMinor: Minor; stockCostMinor: Minor }[] };
  reconciliation: { inventoryDifferenceMinor: Minor; receivablesDifferenceMinor: Minor; payablesDifferenceMinor: Minor };
}

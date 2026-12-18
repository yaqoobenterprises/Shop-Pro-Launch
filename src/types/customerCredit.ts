export interface CreditCustomer {
  id: string;
  kind: 'CUSTOMER';
  name: string;
  phone: string;
  notes: string;
  active: boolean;
  version: number;
  accountNumber: string;
  dueMinor: string;
  advanceMinor: string;
  overdueMinor: string;
  lastActivityDate?: string | null;
}
export interface CustomerListCursor { name: string; id: string }
export interface CreditHistoryCursor { date: string; at: string; id: string }
export interface CreditSummary {
  contacts: string;
  dueMinor: string;
  advanceMinor: string;
  overdueMinor: string;
}
export interface CustomerList {
  revision: string;
  organizationId: string;
  rows: CreditCustomer[];
  hasMore: boolean;
  cursor: CustomerListCursor | null;
  summary: CreditSummary;
  asOf: string;
}
export type CreditHistoryKind = 'SALE' | 'LOAN' | 'OPENING' | 'PAYMENT' | 'OPENING_ADVANCE';
export interface CreditHistoryEntry {
  id: string;
  kind: CreditHistoryKind;
  date: string;
  createdAt: string;
  amountMinor: string;
  remainingMinor: string;
  runningMinor: string;
  dueDate: string | null;
  reference: string;
  note: string;
  accountName: string | null;
  voidedAt: string | null;
  voidReason: string | null;
  manageable: boolean;
}
export interface CustomerDetail {
  revision: string;
  organizationId: string;
  contact: CreditCustomer;
  history: CreditHistoryEntry[];
  hasMore: boolean;
  cursor: CreditHistoryCursor | null;
  asOf: string;
}
export interface CreditPostingReceipt {
  organizationId: string;
  customer: CreditCustomer;
  documentId: string | null;
  paymentId: string | null;
  operation: string;
}
export type CustomerScope = 'all' | 'unpaid' | 'overdue';
export type CreditAction = 'CREATE' | 'EDIT' | 'ARCHIVE' | 'RESTORE' | 'SALE' | 'RECEIVE' | 'LEND' | 'VOID_DOCUMENT' | 'VOID_PAYMENT';
export interface CreditRequest { action: CreditAction; data: Record<string, string | number> }

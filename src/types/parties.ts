export type PartyKind = 'CUSTOMER' | 'SUPPLIER';
export type PartyAction = 'CREATE' | 'EDIT' | 'ARCHIVE' | 'RESTORE' | 'DOCUMENT' | 'PAYMENT' | 'ALLOCATE' | 'UNALLOCATE' | 'VOID_DOCUMENT' | 'VOID_PAYMENT';
export interface PartyAmounts { dueMinor: string; advanceMinor: string; overdueMinor: string }
export interface PartyContact extends PartyAmounts {
  id: string; kind: PartyKind; name: string; phone: string; notes: string; active: boolean; version: number;
}
export interface PartyCursor { at: string; id: string }
export interface PartyPage {
  rows: PartyContact[]; hasMore: boolean; cursor: { name: string; id: string } | null;
  summary: PartyAmounts & { contacts: string }; asOf: string;
}
interface PartyRecord {
  id: string; amountMinor: string; remainingMinor: string; date: string; reference: string; note: string;
  createdAt: string; voidedAt: string | null; voidReason: string | null;
}
export interface DocumentLine { clientId?: string; itemId: string | null; description: string; quantity: string; unitPriceMinor: string }
export interface PartyDocument extends PartyRecord { kind: 'OPENING' | 'SALE' | 'BILL'; dueDate: string | null; lines?: (DocumentLine & { name: string; unit: string; totalMinor: string })[] }
export interface PartyPayment extends PartyRecord { opening: boolean; accountId: string | null; accountName: string | null }
export interface PartyStatement {
  contact: PartyContact; summary: PartyAmounts; documents: PartyDocument[]; payments: PartyPayment[];
  documentsMore: boolean; paymentsMore: boolean; documentsCursor: PartyCursor | null; paymentsCursor: PartyCursor | null; asOf: string;
}

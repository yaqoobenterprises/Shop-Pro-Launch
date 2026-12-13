import type { Account, BookData, Document, JournalLine, Party } from '../core/types';
export type { Account, AccountType, Allocation, BookData, Document, Journal, JournalLine, Party } from '../core/types';
export interface JournalDraft {
  date: string;
  reference: string;
  memo: string;
  lines: Omit<JournalLine, 'id'>[];
}
export interface DocumentDraft {
  kind: Document['kind'];
  partyId: string;
  date: string;
  dueDate?: string;
  reference: string;
  description: string;
  total: number;
  accountId: string;
}
export interface Reconciliation {
  id: string;
  accountId: string;
  from: string;
  to: string;
  opening: number;
  closing: number;
  lineIds: string[];
  completedAt: string;
}
export interface ImportPreviewRow {
  id: string;
  date: string;
  type: string;
  account: string;
  amount: number;
  status: string;
  issue?: string;
  category?: string;
  description?: string;
  issueCode?: string;
  resolvedAccountId?: string;
}
export interface ImportPreview {
  fileName: string;
  sourceHash: string;
  rowCount: number;
  activeCount: number;
  voidCount: number;
  duplicateCount: number;
  errors: string[];
  warnings: string[];
  rows: ImportPreviewRow[];
  accountTotals: { name: string; amount: number; expected?: number; difference?: number; sourceClosing?: number }[];
  payload?: unknown;
}
export interface AccountingWorkspaceProps {
  sourceDrafts?: { id: string; date: string; type: string; amount: number; description: string; status: 'unposted-review' | 'linked-active' | 'linked-voided'; linkedSourceId?: string }[];
  auditEvents?: { id: string; date: string; action: string; revision?: number; operation?: string }[];
  book: BookData;
  businessName: string;
  userName: string;
  mode: 'cloud' | 'local';
  loading?: boolean;
  error?: string;
  lockDate?: string;
  reconciliations?: Reconciliation[];
  onPostJournal: (draft: JournalDraft) => Promise<void>;
  onReverseJournal: (id: string, date: string, reason: string) => Promise<void>;
  onSaveAccount: (account: Account) => Promise<void>;
  onDeleteAccount?: (accountId: string) => Promise<void>;
  onSaveParty: (party: Party) => Promise<void>;
  onCreateDocument: (draft: DocumentDraft) => Promise<void>;
  onAllocate: (input: { documentId: string; paymentId: string; amount: number; date: string }) => Promise<void>;
  onPreviewImport: (text: string, fileName: string, supplementText?: string) => Promise<ImportPreview>;
  onImport: (preview: ImportPreview, allowSuspense: boolean) => Promise<void>;
  onResolveImport?: (preview: ImportPreview, rowId: string, accountId: string) => Promise<ImportPreview>;
  onResumeImport?: () => Promise<ImportPreview | undefined>;
  onSaveReconciliation: (reconciliation: Reconciliation) => Promise<void>;
  onSetLockDate: (date: string) => Promise<void>;
  onSaveBusinessName?: (name: string) => Promise<void>;
  onExportBackup?: () => Promise<void>;
  onRestoreBackup?: (text: string) => Promise<void>;
  onReverseAllocation?: (allocationId: string, date: string, reason: string) => Promise<void>;
  onSignOut: () => void;
  onRefresh?: () => Promise<void>;
}

import type { Account, ImportArchive, Journal } from '../core/types';

export interface ImportIssue {
  severity: 'error' | 'warning'; code: string; message: string;
  row?: number; sourceId?: string;
}
export interface ImportRow {
  rowNumber: number; sourceId: string; source: Record<string, string>;
  active: boolean; amount: number; counterpartAccountId?: string; journalId?: string;
}
export interface LegacySourceDraft {
  id: string; organization_id?: string; type: string; amount_paisa: number;
  category_id: string | null; adjustment_dir: string | null; business_date: string;
  device_entry_time: string; note: string | null; raw_text: string;
  created_by?: string; created_by_name?: string; idempotency_key: string; created_at: string;
  [key: string]: unknown;
}
export interface LegacySupplement {
  capturedAt?: string; organizationId?: string;
  paymentAccounts: { id: string; name: string; type?: string; opening_balance: number | string; balance_paisa: number }[];
  transfers: { id: string; date: string; notes?: string; amount: number | string; status: string; from_account_id: string; to_account_id: string; created_at: string; account_posted?: boolean }[];
  movements: { id: string; account_id: string; amount_paisa: number; transaction_id?: string | null; transfer_id?: string | null }[];
  transactions?: { id: string; business_date: string; account_id: string; amount_paisa: number; status: string; type: string;
    category_id?: string | null; adjustment_dir?: string | null; idempotency_key?: string; organization_id?: string; [key: string]: unknown }[];
  drafts?: LegacySourceDraft[];
  [key: string]: unknown;
}
export interface LegacyImportOptions {
  fileName?: string; accounts?: Account[];
  /** Exact source type:category keys. Classification decisions are explicit. */
  categoryMappings?: Record<string, string>;
  /** Individual decisions take priority; required for ambiguous Home records. */
  rowMappings?: Record<string, string>;
  paymentAccountMappings?: Record<string, string>;
  supplement?: LegacySupplement;
  /** Explicit acknowledgment permits CSV-only migration without claiming bank reconciliation. */
  acknowledgeIncompleteCashbook?: boolean;
}
export interface ImportAccountReconciliation {
  legacyAccountId: string; accountId: string; name: string;
  sourceNet: number; transferNet: number; sourceClosing: number; stagedNet: number; expectedBalance?: number;
  difference: number; sourceDifference?: number; stagedDifference?: number;
}
export interface ImportPreview {
  id: string; fileHash: string; fileName: string; rows: ImportRow[];
  accounts: Account[]; journals: Journal[]; issues: ImportIssue[];
  archive: ImportArchive; blocked: boolean;
  summary: {
    totalRows: number; activeRows: number; voidRows: number; stagedJournals: number;
    unresolvedRows: number; pendingReviewRows: number; duplicateRows: number; from?: string; to?: string;
    sourceCashNet: number; stagedCashNet: number; supplementalTransfers: number;
    completeSource: boolean; reconciliations: ImportAccountReconciliation[];
  };
}

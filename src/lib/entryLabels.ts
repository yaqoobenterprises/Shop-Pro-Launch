import type { LedgerEntryType } from "../types/ledger";

/** User-facing names for ledger classifications; stored values stay unchanged. */
export const ENTRY_TYPE_LABELS: Record<LedgerEntryType, string> = {
  income: "Income",
  expense: "Expense",
  capital_in: "Capital added",
  withdrawal: "Owner withdrawal",
  asset_purchase: "Asset purchase",
  adjustment: "Balance adjustment",
  customer_receipt: "Customer payment / advance",
  supplier_payment: "Payable payment / advance",
  loan_lent: "Cash lent",
  loan_borrowed: "Cash borrowed",
};

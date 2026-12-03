import type { TransactionType } from "../types/ledger";

/** User-facing names for ledger classifications; stored values stay unchanged. */
export const ENTRY_TYPE_LABELS: Record<TransactionType, string> = {
  income: "Income",
  expense: "Expense",
  capital_in: "Capital added",
  withdrawal: "Owner withdrawal",
  adjustment: "Balance adjustment",
};

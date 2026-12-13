import { ENTRY_TYPE_LABELS as labels } from "../../lib/entryLabels";
import React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Eye, Ban } from "lucide-react";
import type { Transaction } from "../../types/ledger";
import { formatPaisa } from "../../lib/money";
import { formatDisplayDate, formatKarachiTime } from "../../lib/dates";
import { receiptAmount, receiptTypeLabel, entryStatusLabel } from "../../lib/receiptPresentation";

export function transactionColumns(onView?: (tx: Transaction) => void, onVoid?: (tx: Transaction) => void, accountLabel = "Account"): ColumnDef<Transaction>[] {
  const columns: ColumnDef<Transaction>[] = [
    { accessorKey: "raw_text", header: "Description", size: 238, cell: ({ row: { original: tx } }) => {
      return <div className="sp-table-cell"><strong title={tx.raw_text}>{tx.raw_text || "—"}</strong><small>{tx.category_name || "Uncategorized"}{tx.note ? ` · ${tx.note}` : ""}</small></div>;
    } },
    { accessorKey: "business_date", header: "Date", size: 104, cell: ({ row: { original: tx } }) => <div className="sp-table-cell"><time dateTime={tx.business_date}>{formatDisplayDate(tx.business_date)}</time>{tx.created_at && <small>{formatKarachiTime(tx.created_at)}</small>}</div> },
    { accessorKey: "type", header: "Type", size: 100, cell: ({ row: { original: tx } }) => <span className={`reports-modern__type-badge type-${tx.type}`}>{receiptTypeLabel(tx)}</span> },
    { accessorKey: "account_name", header: accountLabel, size: 116, cell: ({ getValue }) => String(getValue() || "Account name unavailable") },
    { accessorKey: "amount_paisa", header: "Amount", size: 116, cell: ({ row: { original: tx } }) => {
      const incoming = tx.type === "income" || tx.type === "capital_in" || (tx.type === "adjustment" && tx.adjustment_dir === "in");
      return <strong className={`num ${tx.status === "voided" ? "line-through text-text-muted" : incoming ? "positive" : ""}`}>{incoming ? "+" : ""}{receiptAmount(tx)}</strong>;
    } },
    { accessorKey: "status", header: "Status", size: 90, cell: ({ row: { original: tx } }) => <span className={`status-badge ${tx.status === "voided" ? "voided" : tx.local_posting ? "sp-status-pending" : ""}`}>{entryStatusLabel(tx)}</span> },
  ];
  if (onView || onVoid) columns.push({ id: "actions", header: "Actions", size: 90, enableHiding: false, enableSorting: false, enableResizing: false, cell: ({ row: { original: tx } }) => <div className="sp-table-actions">{onView && <button type="button" className="icon-button" aria-label={`View receipt for ${tx.raw_text || tx.category_name || labels[tx.type]}, ${formatPaisa(tx.amount_paisa)}`} onClick={() => onView(tx)}><Eye size={16} /></button>}{onVoid && tx.status !== "voided" && !tx.local_posting && <button type="button" className="icon-button" aria-label={`Void entry: ${tx.raw_text || tx.category_name || labels[tx.type]}, ${formatPaisa(tx.amount_paisa)}`} onClick={() => onVoid(tx)}><Ban size={16} /></button>}</div> });
  return columns;
}

import { ledgerService } from "./ledgerService";
import { serializeCSV } from "../lib/utils";
import { getKarachiBusinessDate } from "../lib/dates";

/** Record export only: never a database recovery archive. */
export async function prepareSettingsExport(format: "csv" | "json") {
  const rows = await ledgerService.getAllFilteredTransactions(
    { status: "all" },
    { requireCloudSource: true },
  );
  const snapshot = rows.snapshot;
  if (!snapshot || snapshot.source !== 'CLOUD' || !snapshot.complete) throw new Error('A complete cloud snapshot is required for this export.');
  const content = format === "json"
    ? JSON.stringify({ format: 'shop-pro-legacy-record-export-v1', ...snapshot, recoveryArchive: false, transactions: rows }, null, 2)
    : `\uFEFF${serializeCSV(['Source', 'As of', 'Scope', 'Complete', 'Pending entries included', 'Current user legacy queue on this device'], [[snapshot.source, snapshot.asOf, snapshot.scope, 'Yes', 'No', snapshot.pendingLegacyOnDevice ?? 'Unknown']])}\r\n\r\n${serializeCSV(
      ["ID", "Business Date", "Device Time", "Type", "Category", "Amount (Paisa)", "Raw Text", "Status", "Void Reason", "Created By Name"],
      rows.map(row => [
        row.id, row.business_date, row.device_entry_time, row.type,
        row.category_name || "", row.amount_paisa, row.raw_text, row.status,
        row.void_reason || "", row.created_by_name || "",
      ]),
    )}`;
  return {
    content,
    filename: `shop_pro_transactions_${getKarachiBusinessDate()}.${format}`,
    mimeType: format === "json" ? "application/json" : "text/csv;charset=utf-8;",
  };
}

import { postedAccountChange } from "../lib/receiptPresentation";
import { ledgerService } from "./ledgerService";
import { serializeCSV } from "../lib/utils";
import { getKarachiBusinessDate } from "../lib/dates";

/** Record export only: never a database recovery archive. */
export async function prepareSettingsExport(format: "csv" | "json") {
  const rows = await ledgerService.getAllFilteredTransactions(
    { status: "all" },
    { requireCloudSource: true },
  );
  const content = format === "json"
    ? JSON.stringify(rows, null, 2)
    : `\uFEFF${serializeCSV(
      ["ID", "Business Date", "Device Time", "Type", "Category", "Amount (Paisa)", "Raw Text", "Status", "Void Reason", "Created By Name", "Account", "Adjustment Direction", "Posted Account Change (Paisa)"],
      rows.map(row => [
        row.id, row.business_date, row.device_entry_time, row.type,
        row.category_name || "", row.amount_paisa, row.raw_text, row.status,
        row.void_reason || "", row.created_by_name || "", row.account_name || "", row.adjustment_dir || "", postedAccountChange(row) ?? "",
      ]),
    )}`;
  return {
    content,
    filename: `shop_pro_transactions_${getKarachiBusinessDate()}.${format}`,
    mimeType: format === "json" ? "application/json" : "text/csv;charset=utf-8;",
  };
}

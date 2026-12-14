import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LedgerReportsView } from "../src/components/reports/LedgerReportsView";
import { ledgerService } from "../src/services/ledgerService";
import { getKarachiBusinessDate } from "../src/lib/dates";
import { exportReportsWorkbook } from "../src/services/reportExportService";
import type { Transaction } from "../src/types/ledger";

vi.mock("../src/services/reportExportService", () => ({ exportReportsWorkbook: vi.fn().mockResolvedValue(undefined) }));
afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); });

describe("AQVORA report register usability", () => {
  it("removes the duplicate register but exports all filtered records", async () => {
    const date = getKarachiBusinessDate();
    const transactions: Transaction[] = Array.from({ length: 17 }, (_, i) => ({
      id: `tx-${i}`, type: "income", amount_paisa: 10000,
      category_id: "printing", category_name: "Printing", status: "active",
      account_id: "cash", account_name: "Till",
      business_date: date, device_entry_time: `${date}T12:00:00.000Z`,
      raw_text: `Printing ${i}`, note: null, idempotency_key: `intent-${i}`,
      created_by: "owner", created_by_name: "Owner",
      created_at: `${date}T12:00:00.000Z`,
      updated_at: `${date}T12:00:00.000Z`,
    }));
    vi.spyOn(ledgerService, "getCategories").mockResolvedValue([]);
    vi.spyOn(ledgerService, "getAllFilteredTransactions").mockResolvedValue(transactions);
    vi.spyOn(ledgerService, "getPaymentAccounts").mockResolvedValue([]);
    render(<LedgerReportsView />);
    await waitFor(() => expect(screen.getByText("17 entries")).toBeTruthy());
    expect(screen.queryByRole("heading", { name: "Report entries" })).toBeNull();
    expect(screen.queryByText("Other cash movements")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Export", exact:true }));
    fireEvent.click(screen.getByRole("button", { name: "Download", exact:true }));
    await waitFor(() => expect(exportReportsWorkbook).toHaveBeenCalledWith(expect.objectContaining({ transactions, summaryOnly:false }),expect.any(Function)));
  });
});

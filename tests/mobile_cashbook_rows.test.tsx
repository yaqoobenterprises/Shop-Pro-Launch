import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { TransactionMobileRow } from "../src/components/tables/TransactionMobileRow";
import { DataTable } from "../src/components/tables/DataTable";
import type { Transaction } from "../src/types/ledger";

const transaction = { id: "sample", raw_text: "Printing", type: "income", amount_paisa: 50, business_date: "2026-12-02", account_name: "Cash", status: "active" } as Transaction;

describe("mobile cashbook records", () => {
  it("retains fractional money and opens the original transaction", () => {
    const view = vi.fn();
    render(<TransactionMobileRow transaction={transaction} onView={view} />);
    const row = screen.getByRole("button", { name: /Printing/ });
    expect(row).toHaveTextContent("+Rs 0.50");
    fireEvent.click(row);
    expect(view).toHaveBeenCalledWith(transaction);
  });

  it("keeps outgoing adjustments and voided records distinct", () => {
    render(<TransactionMobileRow transaction={{ ...transaction, type: "adjustment", adjustment_dir: "out", status: "voided" }} onView={vi.fn()} />);
    const row = screen.getByRole("button");
    expect(row).toHaveTextContent("−Rs 0.50");
    expect(row).toHaveTextContent("Voided");
    expect(row).toHaveAttribute("data-voided", "true");
  });

  it("uses the same paginated result for compact rows and the table", () => {
    const data = Array.from({ length: 3 }, (_, i) => ({ ...transaction, id: String(i), raw_text: `Entry ${i}` }));
    render(<DataTable data={data} columns={[{ accessorKey: "raw_text", header: "Description" }]} label="Entries" pageSize={2} getRowId={tx => tx.id} renderMobileRow={tx => <TransactionMobileRow transaction={tx} onView={vi.fn()} />} />);
    const list = screen.getByRole("list", { name: "Entries list" });
    expect(within(list).getAllByRole("button")).toHaveLength(2);
    expect(within(list).queryByText("Entry 2")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Next transaction page" }));
    expect(within(list).getAllByRole("button")).toHaveLength(1);
    expect(within(list).getByText("Entry 2")).toBeTruthy();
    expect(screen.getByRole("table")).toHaveTextContent("Entry 2");
  });
});

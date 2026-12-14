import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ReportFiltersPanel } from "../src/components/reports/ReportFiltersPanel";
import { ReportSummary } from "../src/components/reports/ReportSummary";
import { calculateReportTotals } from "../src/lib/reportAnalytics";

const filters = { fromDate: "2026-12-01", toDate: "2026-12-02", type: "all" as const, categoryId: "all" };
function setup() {
  const apply = vi.fn();
  render(<ReportFiltersPanel filters={filters} categories={[]} today="2026-12-02" isLoading={false} onApply={apply} />);
  return apply;
}

describe("report filter workflow", () => {
  it("discards an unapplied edit when cancelled and preserves the applied scope for presets", async () => {
    const apply = setup();
    fireEvent.click(screen.getByRole("button", { name: /^Change report filters/ }));
    fireEvent.click(screen.getByRole("combobox", { name: "Entry type" }));
    fireEvent.click(await screen.findByRole("option", { name: "Expenses" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel", exact: true }));
    expect(apply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Last 7 days" }));
    expect(apply).toHaveBeenCalledWith({ ...filters, fromDate: "2026-11-26" });
    fireEvent.click(screen.getByRole("button", { name: /^Change report filters/ }));
    expect(screen.getByRole("combobox", { name: "Entry type" })).toHaveTextContent("All entry types");
  });

  it("applies a reviewed classification and restores focus to the period control", async () => {
    const apply = setup();
    const trigger = screen.getByRole("button", { name: /^Change report filters/ });
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("combobox", { name: "Entry type" }));
    fireEvent.click(await screen.findByRole("option", { name: "Owner withdrawal" }));
    expect(screen.getByRole("combobox", { name: "Category" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));
    expect(apply).toHaveBeenCalledWith({ ...filters, type: "withdrawal" });
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("does not apply an empty date range", () => {
    const apply = vi.fn();
    render(<ReportFiltersPanel filters={{ ...filters, fromDate: "" }} categories={[]} today="2026-12-02" isLoading={false} onApply={apply} />);
    fireEvent.click(screen.getByRole("button", { name: /^Change report filters/ }));
    fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Choose a start and end date.");
    expect(apply).not.toHaveBeenCalled();
  });

  it("shows missing report data as unavailable rather than zero", () => {
    render(<ReportSummary totals={calculateReportTotals([])} loading={false} unavailable />);
    expect(screen.getAllByLabelText("Amount unavailable")).toHaveLength(3);
    expect(screen.queryByText("Rs 0")).toBeNull();
    expect(screen.getByText("Entry count unavailable")).toBeTruthy();
  });
});

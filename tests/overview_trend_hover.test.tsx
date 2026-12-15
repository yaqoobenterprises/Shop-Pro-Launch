import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { OverviewTrend } from "../src/components/dashboard/OverviewTrend";
import type { ReportTrendBucket } from "../src/lib/reportAnalytics";

vi.mock("../src/services/periodAnalyticsService", () => ({ loadPeriodAnalytics: vi.fn() }));

const rows: ReportTrendBucket[] = [
  { key: "2026-12-01", label: "Dec 1", title: "December 1", income_paisa: 49000, expense_paisa: 20000, net_profit_paisa: 29000, transaction_count: 2 },
  { key: "2026-12-02", label: "Dec 2", title: "December 2", income_paisa: 10000, expense_paisa: 30000, net_profit_paisa: -20000, transaction_count: 2 },
];

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("Overview chart selection", () => {
  it.each(["Bars", "Lines", "Net result"])("shows one guide and tooltip without a shaded column in %s mode", mode => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(600);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(280);
    render(<OverviewTrend rows={rows} range="December" loading={false} unavailable={false} onRetry={vi.fn()} animateEntrance={false} />);
    fireEvent.click(screen.getByRole("button", { name: mode, exact: true }));
    const plot = screen.getByRole("img", { name: /Cash flow/ });
    expect(plot.querySelector(".overview-column")).toBeNull();
    fireEvent.keyDown(plot, { key: "Home" });
    expect(plot.querySelector(".overview-column")).toBeNull();
    expect(plot.querySelectorAll(".overview-guide")).toHaveLength(1);
    expect(screen.getAllByRole("tooltip")).toHaveLength(1);
    expect(screen.getByRole("tooltip")).toHaveTextContent("Rs 290");
    fireEvent.keyDown(plot, { key: "Escape" });
    expect(plot.querySelector(".overview-guide")).toBeNull();
    expect(screen.queryByRole("tooltip")).toBeNull();
  });
});

import React, { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Select } from "../src/components/common/Select";
import { ReferenceControlsContext } from "../src/components/common/referenceControls";
import { AutoGrowTextarea } from "../src/components/common/AutoGrowTextarea";
import { ReportSummary } from "../src/components/reports/ReportSummary";
import { calculateReportTotals } from "../src/lib/reportAnalytics";
import { cashFlowOptions, type ChartTheme } from "../src/components/charts/echartsOptions";

afterEach(cleanup);
function Controlled() {
  const [value, setValue] = useState("a");
  return <ReferenceControlsContext.Provider value={true}>
    <Select aria-label="Account" value={value} onChange={event => setValue(event.target.value)}>
      <option value="a">Cash</option><option value="b" disabled>Unavailable</option><option value="c">Bank</option>
    </Select>
    <output>{value}</output>
  </ReferenceControlsContext.Provider>;
}
describe("Reference workspace controls", () => {
  it("retains a real select and selects an enabled option using the keyboard", async () => {
    const { container } = render(<Controlled />);
    const native = container.querySelector("select")!;
    const trigger = screen.getByRole("combobox", { name: "Account" });
    expect(native).toHaveValue("a");
    expect(native).toHaveAttribute("hidden");
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    const cash = await screen.findByRole("option", { name: "Cash" });
    fireEvent.keyDown(cash, { key: "End" });
    fireEvent.keyDown(screen.getByRole("option", { name: "Bank" }), { key: "Enter" });
    await waitFor(() => expect(native).toHaveValue("c"));
    expect(trigger).toHaveTextContent("Bank");
    expect(trigger).toHaveFocus();
  });
  it("does not add a native backing select to unrelated controls", () => {
    const { container } = render(<Select value="a"><option value="a">Cash</option></Select>);
    expect(container.querySelector("select")).toBeNull();
  });
  it("keeps textarea value and removes the resize grip", () => {
    render(<AutoGrowTextarea aria-label="Business address" value={"Line one\nLine two"} readOnly />);
    expect(screen.getByRole("textbox")).toHaveValue("Line one\nLine two");
    expect(screen.getByRole("textbox")).toHaveStyle({ resize: "none" });
  });
});
describe("Reference report presentation", () => {
  it("uses real comparison values and never invents a percentage for a zero baseline", () => {
    const zero = calculateReportTotals([]);
    const current = { ...zero, income_paisa: 12000, net_profit_paisa: 12000, transaction_count: 2 };
    const previous = { ...zero, income_paisa: 10000, net_profit_paisa: 10000, transaction_count: 1 };
    const { rerender } = render(<ReportSummary totals={current} previous={previous} loading={false} unavailable={false} />);
    expect(screen.getAllByText(/\+20\.0%/)).toHaveLength(2);
    expect(screen.getByText(/\+100\.0% vs previous/)).toBeInTheDocument();
    rerender(<ReportSummary totals={current} previous={zero} loading={false} unavailable={false} />);
    expect(screen.getAllByText(/No prior baseline/)).toHaveLength(3);
    expect(screen.queryByText(/NaN|Infinity/)).toBeNull();
  });
  it("uses signed net bars and a borderless line pointer in reference reports only", () => {
    const theme: ChartTheme = { text:"#fff", muted:"#aaa", grid:"#333", zero:"#666", surface:"#222", border:"#555", income:"#0a0", expense:"#a00", result:"#0aa", palette:[], font:"Manrope" };
    const rows = [{ key:"day", title:"Dec 1", label:"Dec 1", income_paisa:100, expense_paisa:200, net_profit_paisa:-100, transaction_count:2 }];
    expect(cashFlowOptions(rows,"result",theme,true)).toMatchObject({ tooltip:{borderWidth:0,axisPointer:{type:"line"}},series:[{type:"bar",data:[{value:-100,itemStyle:{color:theme.expense}}]}] });
    expect(cashFlowOptions(rows,"result",theme)).toMatchObject({series:[{type:"line",data:[-100]}]});
  });
});

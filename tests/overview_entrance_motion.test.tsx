import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { OverviewCategories } from "../src/components/dashboard/OverviewPanels";
import { EChart } from "../src/components/charts/EChart";

const mocks = vi.hoisted(() => ({ setOption: vi.fn(), on: vi.fn(), resize: vi.fn(), dispose: vi.fn(), reduced: false }));
vi.mock("echarts/core", () => ({ use: vi.fn(), init: () => ({ setOption: mocks.setOption, on: mocks.on, resize: mocks.resize, dispose: mocks.dispose }) }));
vi.mock("motion/react", () => ({ useReducedMotion: () => mocks.reduced }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.clearAllMocks(); mocks.reduced = false; });
const rows = [
  { business_date: "2026-12-01", type: "income" as const, category_id: "a", category_name: "Print", total_paisa: 7500, entry_count: 1 },
  { business_date: "2026-12-01", type: "income" as const, category_id: "b", category_name: "Copy", total_paisa: 2500, entry_count: 1 },
];
const props = { type: "income" as const, rows, total: 10000, loading: false, error: null, onRetry: vi.fn() };
describe("Overview entrance motion", () => {
  it("animates category fills without altering their exact amounts or percentages", () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    render(<OverviewCategories {...props} />);
    const list = screen.getByRole("list", { name: "Income totals by category" });
    expect(list).toHaveAttribute("data-motion", "enter");
    expect(list.querySelector("i")).toHaveStyle({ width: "75%" });
    expect(screen.getByText("75.0%")).toBeInTheDocument();
    expect(screen.getByText("Rs 75")).toBeInTheDocument();
  });
  it("does not replay fills after a subsequent data refresh", () => {
    render(<OverviewCategories {...props} animateEntrance={false} />);
    expect(screen.getByRole("list", { name: "Income totals by category" })).toHaveAttribute("data-motion", "static");
  });
  it("respects reduced motion for category fills", () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduced-motion"), addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    render(<OverviewCategories {...props} />);
    expect(screen.getByRole("list", { name: "Income totals by category" })).toHaveAttribute("data-motion", "static");
  });
  it("installs animated chart options only once on mount, then applies updated values", () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(600);
    const option = { series: [{ type: "bar", data: [75, 25] }] };
    const { rerender } = render(<EChart option={option} label="Trend" animateEntrance />);
    expect(mocks.setOption).toHaveBeenCalledTimes(1);
    expect(mocks.setOption.mock.calls[0][0]).toMatchObject({ animation: true, animationDuration: 1050, series: option.series });
    rerender(<EChart option={{ series: [{ type: "bar", data: [80, 25] }] }} label="Trend" animateEntrance />);
    expect(mocks.setOption).toHaveBeenCalledTimes(2);
    expect(mocks.setOption.mock.calls[1][0].series[0].data).toEqual([80, 25]);
  });
  it.each([true, false])("disables chart entrance for a refresh or reduced-motion preference (%s)", reduced => {
    mocks.reduced = reduced;
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(600);
    render(<EChart option={{ series: [{ type: "bar", data: [75] }] }} label="Trend" animateEntrance={reduced} />);
    expect(mocks.setOption.mock.calls[0][0].animation).toBe(false);
  });
});

import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppSidebar } from "../src/components/layout/AppSidebar";
import { FEATURES } from "../src/config/features";

const mocks = vi.hoisted(() => ({ navigate: vi.fn(), newEntry: vi.fn() }));
vi.mock("../src/context/AppContext", () => ({ useApp: () => ({ currentView: "dashboard", setCurrentView: mocks.navigate, startNewEntry: mocks.newEntry }) }));
vi.mock("../src/context/AuthContext", () => ({ useAuth: () => ({ user: { role: "OWNER" }, isDemoMode: false }) }));
vi.mock("../src/components/layout/ProfileMenu", () => ({ ProfileMenu: () => null }));
afterEach(cleanup);
describe("Sidebar navigation", () => {
  it("offers the separate accounting pages in order and no LedgerMate", () => {
    const original=FEATURES.accounting;
    FEATURES.accounting=true;
    try {
      render(<AppSidebar />);
      const nav=screen.getByRole("navigation",{name:"Main navigation"});
      expect([...nav.querySelectorAll("button")].map(button=>button.getAttribute("aria-label"))).toEqual([
        "Overview","Cash Book","Transactions","People","Chart of Accounts","General Ledger","Journal Entry","Reports",
      ]);
      for(const [label,view] of [["Chart of Accounts","chart"],["General Ledger","ledgers"],["Journal Entry","journal"]]) {
        fireEvent.click(screen.getByRole("button",{name:label,exact:true}));
        expect(mocks.navigate).toHaveBeenLastCalledWith(view);
      }
    } finally { FEATURES.accounting=original; }
  });
  it("has accessible labels and active state without native or custom hover tooltips", () => {
    render(<AppSidebar />);
    const overview = screen.getByRole("button", { name: "Overview", exact: true });
    const cashbook = screen.getByRole("button", { name: "Cash Book", exact: true });
    expect(overview).toHaveAttribute("aria-current", "page");
    expect(overview).not.toHaveAttribute("title");
    expect(cashbook).not.toHaveAttribute("title");
    expect(cashbook).not.toHaveAttribute("data-state");
    fireEvent.mouseEnter(cashbook);
    expect(screen.queryByRole("tooltip")).toBeNull();
    fireEvent.click(cashbook);
    expect(mocks.navigate).toHaveBeenCalledWith("chat");
  });
});

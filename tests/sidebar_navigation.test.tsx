import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppSidebar } from "../src/components/layout/AppSidebar";

const mocks = vi.hoisted(() => ({ navigate: vi.fn(), newEntry: vi.fn() }));
vi.mock("../src/context/AppContext", () => ({ useApp: () => ({ currentView: "dashboard", setCurrentView: mocks.navigate, startNewEntry: mocks.newEntry }) }));
vi.mock("../src/components/layout/navigation", () => ({ useWorkspaceNavigation: () => [{ id: "dashboard", label: "Overview", group: "Workspace", icon: () => null }, { id: "chat", label: "Cash Book", group: "Workspace", icon: () => null }] }));
vi.mock("../src/components/layout/ProfileMenu", () => ({ ProfileMenu: () => null }));
afterEach(cleanup);
describe("Sidebar navigation", () => {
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

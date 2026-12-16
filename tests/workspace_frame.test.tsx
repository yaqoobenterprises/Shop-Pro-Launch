import React, { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { WorkspaceFrame } from "../src/components/layout/WorkspaceFrame";
import { WorkspacePageHeader } from "../src/components/layout/WorkspacePageHeader";
import { WorkspaceToolbar } from "../src/components/layout/WorkspaceChrome";
vi.mock("../src/context/AuthContext", () => ({ useAuth: () => ({ isDemoMode: false }) }));

describe("shared workspace frame", () => {
  it("places the only page title and its actions in the shell, outside scrolling content", () => {
    render(<WorkspaceFrame view="dashboard"><WorkspacePageHeader view="dashboard" actions={<button>New entry</button>} /><p>Page content</p></WorkspaceFrame>);
    const header = screen.getByRole("banner"), main = screen.getByRole("main");
    expect(within(header).getByRole("heading", { level: 1, name: "Overview" })).toBeInTheDocument();
    expect(within(header).getByRole("button", { name: "New entry" })).toBeInTheDocument();
    expect(within(main).queryByRole("heading", { level: 1 })).toBeNull();
    expect(within(main).getByText("Page content")).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });
  it("keeps toolbar input state, focus and node identity across page updates", () => {
    function Page() {
      const [filter, setFilter] = useState(""); const [count, setCount] = useState(0);
      return <WorkspaceFrame view="sales"><WorkspacePageHeader view="sales" />
        <WorkspaceToolbar><input aria-label="Search" value={filter} onChange={e => setFilter(e.target.value)} /></WorkspaceToolbar>
        <button onClick={() => setCount(count + 1)}>Refresh {count}</button></WorkspaceFrame>;
    }
    render(<Page />);
    const input = screen.getByRole("textbox", { name: "Search" });
    fireEvent.change(input, { target: { value: "Unfinished search" } }); input.focus();
    fireEvent.click(screen.getByRole("button", { name: "Refresh 0" }));
    expect(screen.getByRole("textbox")).toBe(input);
    expect(input).toHaveValue("Unfinished search"); expect(input).toHaveFocus();
    expect(screen.getByRole("banner")).toContainElement(input);
  });
  it("keeps settings and the preserved underlying page in separate header slots", () => {
    render(<><div hidden><WorkspaceFrame view="dashboard"><WorkspacePageHeader view="dashboard" /></WorkspaceFrame></div>
      <WorkspaceFrame view="settings"><WorkspacePageHeader view="settings" /></WorkspaceFrame></>);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "Settings" })).toBeInTheDocument();
  });
  it("provides a stable page title while route code is loading", () => {
    render(<WorkspaceFrame view="reports"><p>Loading route</p></WorkspaceFrame>);
    expect(screen.getByRole("heading", { name: "Reports" })).toBeInTheDocument();
  });
});

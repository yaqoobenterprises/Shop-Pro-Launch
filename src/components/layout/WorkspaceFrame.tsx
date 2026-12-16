import type { ReactNode } from "react";
import type { AppView } from "../../context/AppContext";
import { WorkspaceChrome } from "./WorkspaceChrome";
import { Header } from "./Header";
import "./workspace-frame.css";

export function WorkspaceFrame({ view, children, leading }: {
  view: AppView; children: ReactNode; leading?: ReactNode;
}) {
  return <WorkspaceChrome><div className={`sp-workspace-frame${view === "settings" ? " workspace sp-settings-screen" : ""}`} data-view={view}>
    <Header view={view} leading={leading} />
    <main id={view === "settings" ? "settings-main-content" : "main-content"} data-view={view} tabIndex={-1} className="sp-workspace-content">
      {children}
    </main>
  </div></WorkspaceChrome>;
}

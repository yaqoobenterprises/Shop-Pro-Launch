import { Suspense, type ReactNode } from "react";
import { AppSidebar } from "./AppSidebar";
import { Header } from "./Header";
import { NewEntryMenu } from "./NewEntryMenu";
import { MobileNav } from "./MobileNav";
import { TooltipProvider } from "../ui/tooltip";
import { WorkspaceErrorBoundary } from "../common/WorkspaceErrorBoundary";
import { WorkspaceSkeleton } from "../common/WorkspaceSkeleton";

interface Props {
  view: string;
  children: ReactNode;
  notice?: ReactNode;
  overlays?: ReactNode;
}

export function WorkspaceFrame({ view, children, notice, overlays }: Props) {
  return <TooltipProvider delayDuration={350}>
    <div className="app-shell clarity-app">
      {notice}
      <div className="sp-workspace-frame">
        <a href="#main-content" className="sp-skip-link sr-only focus:not-sr-only">Skip to main content</a>
        <AppSidebar />
        <div className="workspace">
          <Header />
          <main key={view} id="main-content" className="sp-workspace-scroll" tabIndex={-1}>
            <WorkspaceErrorBoundary>
              <Suspense fallback={<WorkspaceSkeleton />}>{children}</Suspense>
            </WorkspaceErrorBoundary>
          </main>
          <MobileNav />
        </div>
      </div>
      <NewEntryMenu />
      {overlays}
    </div>
  </TooltipProvider>;
}

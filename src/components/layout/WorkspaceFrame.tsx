import type { ReactNode } from 'react';
import { AppSidebar } from './AppSidebar';
import { Header } from './Header';
import { MobileNav } from './MobileNav';
import { TooltipProvider } from '../ui/tooltip';

/** The live app and its isolated review use the same product shell. */
export function WorkspaceFrame({ children, notice, overlays }: { children: ReactNode; notice?: ReactNode; overlays?: ReactNode }) {
  return <TooltipProvider delayDuration={350}><div className="app-shell clarity-app flex h-dvh w-full min-w-0 flex-col overflow-hidden font-sans text-on-surface">
    {notice}
    <div className="flex min-h-0 flex-1 overflow-hidden">
      <a href="#main-content" className="sr-only z-50 rounded-md bg-white px-4 py-2 text-sm font-semibold text-primary focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Skip to main content</a>
      <AppSidebar />
      <div className="workspace flex min-w-0 flex-1 flex-col overflow-hidden"><Header /><main id="main-content" tabIndex={-1} className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0">{children}</main></div>
      <MobileNav />
    </div>
    {overlays}
  </div></TooltipProvider>;
}

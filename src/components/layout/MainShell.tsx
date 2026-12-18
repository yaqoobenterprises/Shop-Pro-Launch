import { useAuth } from "../../context/AuthContext";
import { useApp } from "../../context/AppContext";
import { useI18n } from "../../i18n";
import React, { Suspense, lazy, useEffect, useRef } from "react";
import { ArrowLeft, LockKeyhole } from "lucide-react";
import { AppSidebar } from "../../components/layout/AppSidebar";
import { WorkspaceErrorBoundary } from "../../components/common/WorkspaceErrorBoundary";
import { WorkspaceSkeleton } from "../../components/common/WorkspaceSkeleton";
import { MobileNav } from "../../components/layout/MobileNav";
import { WorkspaceFrame } from "./WorkspaceFrame";
import { useWorkspacePreload } from "../../hooks/useWorkspacePreload";
import { useWorkspaceScrollbars } from "../../hooks/useWorkspaceScrollbars";
import { workspaceViews } from "../../components/layout/navigation";
import { useConfirmation } from "../../components/common/useConfirmation";
import { ToastContainer } from "../../components/common/ToastContainer";
const ShortcutsHelpModal = lazy(() => import("../../components/layout/ShortcutsHelpModal").then(module => ({ default: module.ShortcutsHelpModal })));

import {
  ledgerService,
  OFFLINE_SYNC_COMPLETE_EVENT,
} from "../../services/ledgerService";

const FirstRunRegionalModal = lazy(() => import("../../components/settings/FirstRunRegionalModal").then(module => ({ default: module.FirstRunRegionalModal })));
import { isFeatureEnabled } from "../../config/features";
import { inventoryEnabled } from "../../config/inventory";
import { APP_NAME } from "../../config/app";


const CashbookView = lazy(() =>
  import("../../components/chat/CashbookView").then((module) => ({ default: module.CashbookView })),
);
const LedgerDashboardView = lazy(() =>
  import("../../components/dashboard/LedgerDashboardView").then((module) => ({ default: module.LedgerDashboardView })),
);
const TransactionsExplorerView = lazy(() =>
  import("../../components/sales/TransactionsExplorerView").then((module) => ({ default: module.TransactionsExplorerView })),
);
const LedgerReportsView = lazy(() =>
  import("../../components/reports/LedgerReportsView").then((module) => ({ default: module.LedgerReportsView })),
);
const LedgerSettingsView = lazy(() =>
  import("../../components/settings/LedgerSettingsView").then((module) => ({ default: module.LedgerSettingsView })),
);
const AccountsView = lazy(() =>
  import("../../components/accounts/AccountsWorkspace").then((module) => ({ default: module.AccountsWorkspace })),
);

const LedgersWorkspace = lazy(() => import("../accounts/LedgersWorkspace").then(module => ({ default: module.LedgersWorkspace })));
const AccountChartWorkspace = lazy(() => import("../accounts/AccountChart").then(module => ({ default: module.AccountChartWorkspace })));
const PeopleView=lazy(()=>import("../credit/PeopleView").then(module=>({default:module.PeopleView})));

export const MainShell: React.FC = () => {
  useWorkspaceScrollbars();
  useWorkspacePreload();
  const { currentView, settingsOpen, closeSettings, isShortcutsHelpOpen, openCustomerCredit } = useApp();
  const { confirm: confirmSettingsExit, confirmationDialog: settingsExitDialog } = useConfirmation();
  const leaveSettings = async () => {
    if (document.querySelector('#settings-main-content [data-settings-unsaved="true"]') && !await confirmSettingsExit({ title: "Discard profile changes?", description: "Your unsaved profile edits will be lost.", action: "Discard changes" })) return;
    closeSettings();
  };
  const { organization, user, lock, hasPinSetup, isDemoMode } = useAuth();
  const { t } = useI18n();
  const accounting=isFeatureEnabled("accounting");
  const activeView = currentView === "credit" ? (accounting ? "people" : "accounts") :
    currentView === "ai" ? "chat" : currentView === "people" && !accounting ? "accounts" :
      currentView === "inventory" && !inventoryEnabled ? "chat" : currentView;
  const pageName = t(workspaceViews[settingsOpen ? "settings" : activeView].label);
  const settingsBack = useRef<HTMLButtonElement>(null);
  const wasInSettings = useRef(false);
  useEffect(() => {
    if (settingsOpen) settingsBack.current?.focus();
    else if (wasInSettings.current) document.getElementById("main-content")?.focus({ preventScroll: true });
    wasInSettings.current = settingsOpen;
  }, [settingsOpen]);
  const regionSettingsEnabled = isFeatureEnabled("regionSettings");
  const [showRegionalSetup, setShowRegionalSetup] = React.useState(false);

  useEffect(() => {
    document.title = `${pageName} · ${APP_NAME}`;
    return () => { document.title = APP_NAME; };
  }, [pageName]);

  useEffect(() => {
    setShowRegionalSetup(Boolean(
      !isDemoMode && regionSettingsEnabled && user?.role === "OWNER" && organization.region_configured === false,
    ));
  }, [isDemoMode, regionSettingsEnabled, user?.id, user?.role, organization.id, organization.region_configured]);

  const [syncIssue, setSyncIssue] = React.useState(false);
  const [syncing, setSyncing] = React.useState(false);
  useEffect(() => {
    let active = true, pending = false, inFlight = false;
    const synchronize = async () => {
      if (inFlight) { pending = true; return; }
      inFlight = true;
      setSyncing(true);
      try {
        do {
          pending = false;
          const result = await ledgerService.flushOfflineQueue();
          if (!active) return;
          if (result.errors.length || result.syncedCount) setSyncIssue(Boolean(result.errors.length));
          if (result.syncedCount > 0) window.dispatchEvent(new CustomEvent(OFFLINE_SYNC_COMPLETE_EVENT, { detail: result }));
        } while (pending && active);
      } catch {
        if (active) setSyncIssue(true);
      } finally {
        inFlight = false;
        if (active) setSyncing(false);
      }
    };
    const run = () => { void synchronize(); };
    const foreground = () => { if (document.visibilityState === "visible") run(); };
    const signals = ["online", "shop-pro:cloud-session-ready", "shop-pro:retry-sync"];
    run();
    for (const signal of signals) window.addEventListener(signal, run);
    document.addEventListener("visibilitychange", foreground);
    return () => {
      active = false;
      for (const signal of signals) window.removeEventListener(signal, run);
      document.removeEventListener("visibilitychange", foreground);
    };
  }, []);

  const renderActiveView = () => {
    switch (activeView) {
      case "chat":
      case "journal":
        return <CashbookView />;
      case "dashboard":
        return <LedgerDashboardView />;
      case "sales":
        return <TransactionsExplorerView onOpenCustomer={openCustomerCredit} />;
      case "reports":
        return <LedgerReportsView />;
      case "ledgers":
        return <LedgersWorkspace />;
      case "chart":
        return <AccountChartWorkspace />;
      case "people":
        return <PeopleView />;
      case "accounts":
        return <AccountsView />;
      default:
        return <CashbookView />;
    }
  };

  return (
    <div className="app-shell clarity-app flex h-dvh w-full min-w-0 flex-col overflow-hidden font-sans text-on-surface">
      <a
        href={settingsOpen ? "#settings-main-content" : "#main-content"}
        className="sr-only z-50 rounded-md bg-white px-4 py-2 text-sm font-semibold text-primary shadow-level-2 focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Skip to main content
      </a>
      <div className="sp-main-workspace flex flex-1 min-h-0 w-full overflow-hidden" hidden={settingsOpen} inert={settingsOpen}>
        <AppSidebar />

        <div className="workspace flex flex-1 flex-col overflow-hidden min-w-0">
          <WorkspaceFrame key={activeView} view={activeView}>
            {syncIssue && <div role="status" className="toast-note mx-4 my-2 flex flex-wrap items-center gap-2">
              <span>Some work is still saved on this device.</span>
              <button type="button" className="button button-secondary" disabled={syncing}
                onClick={() => window.dispatchEvent(new Event("shop-pro:retry-sync"))}>{syncing ? "Syncing…" : "Retry sync"}</button>
            </div>}
            <WorkspaceErrorBoundary><Suspense
              fallback={
                <WorkspaceSkeleton view={activeView} />
              }
            >
              {renderActiveView()}
            </Suspense></WorkspaceErrorBoundary>
          </WorkspaceFrame>
        </div>
      </div>
      {settingsOpen ? (
        <WorkspaceFrame view="settings" leading={<>
          <button ref={settingsBack} type="button" className="sp-settings-back" onClick={() => void leaveSettings()}><ArrowLeft size={19} aria-hidden="true" />{t("header.backToWorkspace")}</button>
          {hasPinSetup && !isDemoMode && <button type="button" className="sp-settings-lock" onClick={lock}><LockKeyhole size={17} aria-hidden="true" />{t("header.lockRegister")}</button>}
        </>}>
          <WorkspaceErrorBoundary><Suspense fallback={<WorkspaceSkeleton view="settings" />}><LedgerSettingsView /></Suspense></WorkspaceErrorBoundary>
          {settingsExitDialog}
        </WorkspaceFrame>
      ) : <MobileNav />}

      <Suspense fallback={null}>{isShortcutsHelpOpen && <ShortcutsHelpModal />}</Suspense>
      <ToastContainer />
      {showRegionalSetup && <Suspense fallback={null}><FirstRunRegionalModal
        isOpen={showRegionalSetup}
        onClose={() => setShowRegionalSetup(false)}
      /></Suspense>}
    </div>
  );
};

import { WorkspaceReadProvider } from "./context/WorkspaceReadCache";
import React, { Suspense, lazy, useEffect, useRef } from "react";
import { ArrowLeft, LockKeyhole } from "lucide-react";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { AppProvider, useApp } from "./context/AppContext";
import { I18nProvider, useI18n } from "./i18n";
import { AppSidebar } from "./components/layout/AppSidebar";
import { TooltipProvider } from "./components/ui/tooltip";
import { WorkspaceErrorBoundary } from "./components/common/WorkspaceErrorBoundary";
import { WorkspaceOpening } from "./components/common/WorkspaceOpening";
import { WorkspaceSkeleton } from "./components/common/WorkspaceSkeleton";
import { MobileNav } from "./components/layout/MobileNav";
import { Header } from "./components/layout/Header";
import { useWorkspaceScrollbars } from "./hooks/useWorkspaceScrollbars";
import { workspaceViews } from "./components/layout/navigation";
import { useConfirmation } from "./components/common/useConfirmation";
import { ToastContainer } from "./components/common/ToastContainer";
const ShortcutsHelpModal = lazy(() => import("./components/layout/ShortcutsHelpModal").then(module => ({ default: module.ShortcutsHelpModal })));
import { AuthScreen, LockScreen } from "./components/auth/LockScreen";
import { MfaChallengeScreen } from "./components/auth/MfaChallengeScreen";
import { RegionProvider } from "./regional/region";

// Modern Shop Ledger Views
import {
  ledgerService,
  OFFLINE_SYNC_COMPLETE_EVENT,
} from "./services/ledgerService";

import { LandingPage } from "./components/landing/LandingPage";
const FirstRunRegionalModal = lazy(() => import("./components/settings/FirstRunRegionalModal").then(module => ({ default: module.FirstRunRegionalModal })));
import { isFeatureEnabled } from "./config/features";
import { inventoryEnabled } from "./config/inventory";
import { APP_NAME } from "./config/app";
import { getUserPreferences } from "./services/userPreferencesService";

const CashbookView = lazy(() =>
  import("./components/chat/CashbookView").then((module) => ({ default: module.CashbookView })),
);
const LedgerMateView = lazy(() =>
  import("./components/chat/LedgerMateView").then((module) => ({ default: module.LedgerMateView })),
);
const LedgerDashboardView = lazy(() =>
  import("./components/dashboard/LedgerDashboardView").then((module) => ({ default: module.LedgerDashboardView })),
);
const TransactionsExplorerView = lazy(() =>
  import("./components/sales/TransactionsExplorerView").then((module) => ({ default: module.TransactionsExplorerView })),
);
const LedgerReportsView = lazy(() =>
  import("./components/reports/LedgerReportsView").then((module) => ({ default: module.LedgerReportsView })),
);
const LedgerSettingsView = lazy(() =>
  import("./components/settings/LedgerSettingsView").then((module) => ({ default: module.LedgerSettingsView })),
);
const AccountsView = lazy(() =>
  import("./components/accounts/AccountsView").then((module) => ({ default: module.AccountsView })),
);


const I18nPreferenceSync: React.FC = () => {
  const { user, isCloudAccount } = useAuth();
  const { setLanguage } = useI18n();
  const languageEnabled = isFeatureEnabled("languageUr");

  useEffect(() => {
    if (!languageEnabled || !user?.id) return;
    let active = true;
    void getUserPreferences(user.id).then(({ language }) => {
      if (active) setLanguage(language);
    });
    return () => {
      active = false;
    };
  }, [languageEnabled, user?.id, isCloudAccount, setLanguage]);

  return null;
};

const MainShell: React.FC = () => {
  useWorkspaceScrollbars();
  useEffect(() => {
    // Warm the frequently used page code, not financial requests, after startup.
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType || "")) return;
    const warm = () => { void Promise.allSettled([import("./components/chat/CashbookView"), import("./components/dashboard/LedgerDashboardView"), import("./components/sales/TransactionsExplorerView")]); };
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(warm);
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(warm, 1000);
    return () => window.clearTimeout(id);
  }, []);
  const { currentView, settingsOpen, closeSettings, isShortcutsHelpOpen } = useApp();
  const { confirm: confirmSettingsExit, confirmationDialog: settingsExitDialog } = useConfirmation();
  const leaveSettings = async () => {
    if (document.querySelector('#settings-main-content [data-settings-unsaved="true"]') && !await confirmSettingsExit({ title: "Discard profile changes?", description: "Your unsaved profile edits will be lost.", action: "Discard changes" })) return;
    closeSettings();
  };
  const { organization, user, lock, hasPinSetup, isDemoMode } = useAuth();
  const { t } = useI18n();
  const activeView = currentView === "inventory" && !inventoryEnabled ? "chat" : currentView;
  const pageName = t(workspaceViews[settingsOpen ? "settings" : activeView].label);
  const settingsBack = useRef<HTMLButtonElement>(null);
  const wasInSettings = useRef(false);
  useEffect(() => {
    if (settingsOpen) settingsBack.current?.focus();
    else if (wasInSettings.current) document.getElementById("main-content")?.focus();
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
      regionSettingsEnabled && user?.role === "OWNER" && organization.region_configured === false,
    ));
  }, [regionSettingsEnabled, user?.id, user?.role, organization.id, organization.region_configured]);

  useEffect(() => {
    let syncInFlight: Promise<void> | undefined;
    const synchronizeOfflineWork = () => {
      if (syncInFlight) return;
      syncInFlight = ledgerService
        .flushOfflineQueue()
        .then((result) => {
          window.dispatchEvent(new CustomEvent(OFFLINE_SYNC_COMPLETE_EVENT, {
            detail: result,
          }));
        })
        .catch((error: unknown) => {
          console.error("Could not synchronize offline ledger work:", error);
        })
        .finally(() => {
          syncInFlight = undefined;
        });
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") synchronizeOfflineWork();
    };

    synchronizeOfflineWork();
    window.addEventListener("online", synchronizeOfflineWork);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.removeEventListener("online", synchronizeOfflineWork);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  const renderActiveView = () => {
    switch (activeView) {
      case "chat":
        return <CashbookView />;
      case "ai":
        return <LedgerMateView />;
      case "dashboard":
        return <LedgerDashboardView />;
      case "sales":
        return <TransactionsExplorerView />;
      case "reports":
        return <LedgerReportsView />;
      case "accounts":
        return <AccountsView />;
      default:
        return <CashbookView />;
    }
  };

  return (
    <TooltipProvider delayDuration={350}><div className="app-shell clarity-app flex h-dvh w-full min-w-0 flex-col overflow-hidden font-sans text-on-surface">
      <div className="sp-main-workspace flex flex-1 min-h-0 w-full overflow-hidden" hidden={settingsOpen} inert={settingsOpen}>
        <a
          href="#main-content"
          className="sr-only z-50 rounded-md bg-white px-4 py-2 text-sm font-semibold text-primary shadow-level-2 focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
        >
          Skip to main content
        </a>
        <AppSidebar />


        {/* Main Content Area */}
        <div className="workspace flex flex-1 flex-col overflow-hidden min-w-0">
          <Header />

          <main
            key={activeView}
            id="main-content"
            tabIndex={-1}
            className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0"
          >
            <WorkspaceErrorBoundary><Suspense
              fallback={
                <WorkspaceSkeleton view={activeView} />
              }
            >
              {renderActiveView()}
            </Suspense></WorkspaceErrorBoundary>
          </main>
        </div>

        <MobileNav />
      </div>

      {settingsOpen && <main className="workspace sp-settings-screen" id="settings-main-content">
        <div className="sp-settings-topbar">
          <button ref={settingsBack} type="button" className="sp-settings-back" onClick={() => void leaveSettings()}><ArrowLeft size={19} aria-hidden="true" />{t("header.backToWorkspace")}</button>
          {hasPinSetup && !isDemoMode && <button type="button" className="sp-settings-lock" onClick={lock}><LockKeyhole size={17} aria-hidden="true" />{t("header.lockRegister")}</button>}
        </div>
        <WorkspaceErrorBoundary><Suspense fallback={<WorkspaceSkeleton view="settings" />}><LedgerSettingsView /></Suspense></WorkspaceErrorBoundary>
        {settingsExitDialog}
      </main>}

      {/* Global Modals & Overlays */}
      <Suspense fallback={null}>{isShortcutsHelpOpen && <ShortcutsHelpModal />}</Suspense>
      <ToastContainer />
      {showRegionalSetup && <Suspense fallback={null}><FirstRunRegionalModal
        isOpen={showRegionalSetup}
        onClose={() => setShowRegionalSetup(false)}
      /></Suspense>}
    </div></TooltipProvider>
  );
};

const WorkspaceGate: React.FC = () => {
  const {
    organization,
    isCloudAccount,
    isLoading,
    isLocked,
    user,
    isPasswordRecovery,
    mfaChallengeRequired,
    isDemoMode,
    enterDemoMode,
  } = useAuth();
  const { t } = useI18n();
  const [authMode, setAuthMode] = React.useState<"signIn" | "signUp" | null>(null);
  const [returnedFromAuth, setReturnedFromAuth] = React.useState(false);

  if (isLoading) {
    return (
      <WorkspaceOpening label={t("app.loadingWorkspace")} />
    );
  }

  // If password recovery is active, show password reset form
  if (isPasswordRecovery) {
    return <AuthScreen />;
  }

  if (mfaChallengeRequired) return <MfaChallengeScreen />;

  // If no active user session and not in demo mode
  if (!user && !isDemoMode) {
    if (authMode) {
      return (
        <AuthScreen initialMode={authMode} onBack={() => {
          setReturnedFromAuth(true);
          setAuthMode(null);
        }} />
      );
    }
    return (
      <LandingPage
        focusOnReturn={returnedFromAuth}
        onTryDemo={async () => {
          await enterDemoMode();
        }}
        onOpenAuth={(mode) => setAuthMode(mode || "signIn")}
      />
    );
  }

  // PIN unlock remains optional for accounts that configured it (and not demo mode).
  if (isLocked && !isDemoMode) {
    return <LockScreen />;
  }

  return <WorkspaceReadProvider key={JSON.stringify([user?.id, organization.id, user?.role, isDemoMode, isCloudAccount])}><MainShell /></WorkspaceReadProvider>;
};

const RegionalWorkspace: React.FC = () => {
  const { organization } = useAuth();
  return (
    <RegionProvider
      organizationId={organization.id}
      currency={organization.currency}
      currencySymbol={organization.currency_symbol}
      timeZone={organization.timezone}
      country={organization.country}
    >
      <WorkspaceGate />
    </RegionProvider>
  );
};

export default function App() {
  return (
    <AuthProvider>
      <AppProvider>
        <I18nProvider>
          <I18nPreferenceSync />
          <RegionalWorkspace />
        </I18nProvider>
      </AppProvider>
    </AuthProvider>
  );
}

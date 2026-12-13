import React, { Suspense, lazy, useEffect } from "react";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { AppProvider, useApp } from "./context/AppContext";
import { I18nProvider, useI18n } from "./i18n";
import { WorkspaceOpening } from "./components/common/WorkspaceOpening";
import { WorkspaceFrame } from "./components/layout/WorkspaceFrame";
import { resolveWorkspaceView, workspaceViews } from "./components/layout/navigation";
import { ToastContainer } from "./components/common/ToastContainer";
const ShortcutsHelpModal = lazy(() => import("./components/layout/ShortcutsHelpModal").then(module => ({ default: module.ShortcutsHelpModal })));
const QuickExpenseModal = lazy(() => import("./components/expenses/QuickExpenseModal").then(module => ({ default: module.QuickExpenseModal })));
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
import { APP_NAME } from "./config/app";
import { getUserPreferences } from "./services/userPreferencesService";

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
  const { currentView, isQuickExpenseOpen, isShortcutsHelpOpen } = useApp();
  const { organization, user } = useAuth();
  const { t } = useI18n();
  const activeView = resolveWorkspaceView(currentView);
  const pageName = t(workspaceViews[activeView].label);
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

  const ActiveView = workspaceViews[activeView].component;

  return <WorkspaceFrame view={activeView} overlays={<>
    <Suspense fallback={null}>
      {isQuickExpenseOpen && <QuickExpenseModal />}
      {isShortcutsHelpOpen && <ShortcutsHelpModal />}
      {showRegionalSetup && <FirstRunRegionalModal isOpen onClose={() => setShowRegionalSetup(false)} />}
    </Suspense>
    <ToastContainer />
  </>}>
    <ActiveView />
  </WorkspaceFrame>;
};

const WorkspaceGate: React.FC = () => {
  const {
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

  return <MainShell />;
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

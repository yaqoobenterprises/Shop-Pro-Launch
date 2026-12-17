import React, { Suspense, lazy, useEffect } from "react";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { AppProvider } from "./context/AppContext";
import { WorkspaceReadProvider } from "./context/WorkspaceReadCache";
import { I18nProvider, useI18n } from "./i18n";
import { WorkspaceOpening } from "./components/common/WorkspaceOpening";
import { RegionProvider } from "./regional/region";
import { LandingPage } from "./components/landing/LandingPage";
import { isFeatureEnabled } from "./config/features";
import { getUserPreferences } from "./services/userPreferencesService";
import { getSecurityGeneration } from "./lib/security";

const MainShell = lazy(() => import("./components/layout/MainShell").then(module => ({ default: module.MainShell })));
const AuthScreen = lazy(() => import("./components/auth/LockScreen").then(module => ({ default: module.AuthScreen })));
const LockScreen = lazy(() => import("./components/auth/LockScreen").then(module => ({ default: module.LockScreen })));
const MfaChallengeScreen = lazy(() => import("./components/auth/MfaChallengeScreen").then(module => ({ default: module.MfaChallengeScreen })));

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

const WorkspaceGate: React.FC = () => {
  const {
    organization,
    isCloudAccount,
    isLoading,
    sessionRestoreFailed,
    signOut,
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
  useEffect(() => {
    if (user?.id || (isLoading && localStorage.getItem("yaqoob_active_profile"))) {
      // Fetch the initial page alongside session restoration, avoiding a second code waterfall.
      void Promise.allSettled([import("./components/layout/MainShell"), import("./components/dashboard/LedgerDashboardView")]);
    }
  }, [isLoading, user?.id]);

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

  // A restoration failure is not the same as an absent session.
  if (sessionRestoreFailed && !user && !isDemoMode) {
    return (
      <main className="workspace-opening">
        <h1 className="text-lg font-semibold" role="alert">Could not restore your workspace</h1>
        <p>Check your connection and try again. You do not need to create another account.</p>
        <div className="workspace-render-error__actions">
          <button type="button" className="aq-auth__submit" onClick={() => window.location.reload()}>Try again</button>
          <button type="button" className="auth-inline-action min-h-10 px-1 font-medium text-primary hover:underline cursor-pointer" onClick={() => void signOut()}>Sign out</button>
        </div>
      </main>
    );
  }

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

  return <WorkspaceReadProvider key={JSON.stringify([user?.id, organization.id, user?.role, isDemoMode, isCloudAccount, getSecurityGeneration()])}><MainShell /></WorkspaceReadProvider>;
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
      <Suspense fallback={<WorkspaceOpening label="Opening Shop Pro…" />}>
        <WorkspaceGate />
      </Suspense>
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

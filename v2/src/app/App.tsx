import { lazy, Suspense, useLayoutEffect, useEffect, useRef, type ComponentType } from "react";
import { DataProvider, useAppPhase, useBook, useRuntime, useSession } from "../data/hooks";
import type { DataRuntime } from "../data/runtime";
import { Skeleton } from "../ui/Skeleton";
import { Shell } from "./Shell";
import { RouterContext, RouteContext, useRoute, useRouter } from "./navigation";
import { Router, pages, publicPages, safeNext } from "./router";
import { RouteBoundary } from "./RouteBoundary";
import { Later, screen, useWarmScreens, warm } from "./screen";
import { Brand } from "./Brand";
import { Toast } from "../ui/Toast";
const DailyOverlays = screen(() => import("./daily/EntryDrawer").then(m => ({ default: m.DailyOverlays })));
const OverviewPage = screen(() => import("./pages/OverviewPage"));
const EntryPage = screen(() => import("./pages/EntryPage"));
const TransactionsPage = screen(() => import("./pages/TransactionsPage"));
const PeoplePage = screen(() => import("./pages/PeoplePage"));
const AuthPage = lazy(() => import("./pages/AuthPage"));
const SetupPage = lazy(() => import("./pages/SetupPage"));
const bookPages: Record<string, ComponentType> = {
  "/items": screen(() => import("./books/ItemsPage")),
  "/receivables": screen(() => import("./books/DuesPage")),
  "/payables": screen(() => import("./books/DuesPage")),
  "/journal": screen(() => import("./books/JournalPage")),
  "/ledger": screen(() => import("./books/LedgerPage")),
  "/accounts": screen(() => import("./books/AccountsPage")),
  "/profit": screen(() => import("./books/ProfitPage")),
  "/balance": screen(() => import("./books/BalancePage")),
};
const loadSettings = () => import("./books/SettingsPage"),
  SettingsPage = lazy(loadSettings);
warm(loadSettings, () => import("./daily/NewEntryDrawer"));
export const LANDING = "/welcome";
export function guard(path: string, search: string, phase: string, signedIn: boolean) {
  const full = path + search,
    next = safeNext(new URLSearchParams(search).get("next"));
  if (phase === "starting") return null;
  // The site root: books for a signed-in person, the landing page for everyone else (also when an old or
  // expired sign-in got past root-route.js).
  if (path === "/") return signedIn ? "/overview" : LANDING;
  if (!signedIn) return publicPages.has(path) ? null : `/sign-in?next=${encodeURIComponent(full)}`;
  if (phase === "mfa")
    return path === "/mfa" ? null : `/mfa?next=${encodeURIComponent(publicPages.has(path) ? next : full)}`;
  if (path === "/reset") return null;
  if (phase === "no-business") return path === "/setup" ? null : "/setup";
  if (publicPages.has(path) || path === "/mfa")
    return publicPages.has(next.split("?")[0]!) || next.startsWith("/mfa") ? "/overview" : next;
  return null;
}
function ContentSkeleton() {
  return (
    <div className="first-sync">
      <Skeleton label="Loading your books" height={20} width="40%" />
      <Skeleton height={44} />
      <Skeleton height={44} />
      <Skeleton height={44} />
    </div>
  );
}
function Application() {
  const runtime = useRuntime(),
    router = useRouter(),
    route = useRoute();
  const background = useRef(route.path === "/settings" ? { ...route, path: "/overview", search: "" } : route);
  if (route.path !== "/settings") background.current = route;
  const displayRoute = route.path === "/settings" ? background.current : route;
  const phase = useAppPhase(),
    session = useSession();
  const hasBook = useBook(b => !!b);
  useWarmScreens(hasBook);
  const redirect = guard(route.path, route.search, phase, !!session);
  const isAuth = publicPages.has(route.path) || ["/reset", "/mfa", "/setup"].includes(route.path);
  const title = pages.find(([path]) => `/${path}` === route.path)?.[1] ?? "Page not found";
  const displayTitle = pages.find(([path]) => `/${path}` === displayRoute.path)?.[1] ?? "Page not found",
    BookPage = bookPages[displayRoute.path];
  const authTitle: Record<string, string> = {
    "/sign-in": "Sign in",
    "/sign-up": "Create account",
    "/verify": "Verify email",
    "/mfa": "Two-step verification",
    "/forgot": "Forgot password",
    "/reset": "Reset password",
    "/setup": "Set up your business",
  };
  const focusedPath = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (redirect === LANDING)
      location.replace(/^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? "/welcome.html" : LANDING); // a static page, not an app route
    else if (redirect) router.navigate(redirect, true);
  }, [redirect, router]);
  useLayoutEffect(() => {
    document.title = `${isAuth ? (authTitle[route.path] ?? "Shop Pro") : title} · Shop Pro`;
    if (!isAuth && focusedPath.current !== route.path) {
      document.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true });
      router.restore();
    }
    focusedPath.current = route.path;
  }, [route.key, isAuth, title, router]);
  // New sessions can be verified while the MFA view is mounted, without an org switch.
  const previousMfa = useRef(phase === "mfa");
  useEffect(() => {
    if (previousMfa.current && phase !== "mfa") void runtime.refresh();
    previousMfa.current = phase === "mfa";
  }, [phase, runtime]);
  if (isAuth)
    return (
      <RouteBoundary key={route.path}>
        <Suspense
          fallback={
            <main className="auth-layout">
              <section className="auth-panel">
                <Brand />
                <ContentSkeleton />
              </section>
            </main>
          }
        >
          {route.path === "/setup" ? <SetupPage /> : <AuthPage key={route.path} />}
        </Suspense>
      </RouteBoundary>
    );
  return (
    <>
      <RouteContext.Provider value={displayRoute}>
        <Shell
          title={displayTitle}
          onReview={review =>
            router.navigate(
              `${displayRoute.path}?${new URLSearchParams({ ...Object.fromEntries(new URLSearchParams(displayRoute.search)), review })}`,
            )
          }
        >
          <RouteBoundary key={displayRoute.path}>
            <div className="page-content" key={displayRoute.path}>
              {phase === "offline-first-open" ? (
                <p className="first-open" role="status">
                  Connect to the internet to open your books on this device for the first time
                </p>
              ) : phase === "first-sync" || phase === "starting" || !hasBook ? (
                <ContentSkeleton />
              ) : (
                <Suspense
                  fallback={
                    <Later>
                      <ContentSkeleton />
                    </Later>
                  }
                >
                  {displayRoute.path === "/overview" ? (
                    <OverviewPage />
                  ) : displayRoute.path === "/entry" ? (
                    <EntryPage />
                  ) : displayRoute.path === "/transactions" ? (
                    <TransactionsPage />
                  ) : displayRoute.path === "/people" ? (
                    <PeoplePage />
                  ) : BookPage ? (
                    <BookPage />
                  ) : null}
                  <DailyOverlays />
                </Suspense>
              )}
            </div>
          </RouteBoundary>
        </Shell>
      </RouteContext.Provider>
      {route.path === "/settings" && hasBook && (
        <Suspense fallback={null}>
          <SettingsPage returnTo={displayRoute.path + displayRoute.search} />
        </Suspense>
      )}
    </>
  );
}
export function App({ runtime, router }: { runtime: DataRuntime; router: Router }) {
  return (
    <DataProvider runtime={runtime}>
      <RouterContext.Provider value={router}>
        <RouteBoundary>
          <Application />
        </RouteBoundary>
        <Toast />
      </RouterContext.Provider>
    </DataProvider>
  );
}

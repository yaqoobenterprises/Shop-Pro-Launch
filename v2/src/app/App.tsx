import { lazy, Suspense, useLayoutEffect, useEffect, useRef } from "react";
import { DataProvider, useAppPhase, useBook, useRuntime, useSession } from "../data/hooks";
import type { DataRuntime } from "../data/runtime";
import { Skeleton } from "../ui/Skeleton";
import { Shell } from "./Shell";
import { RouterContext, useRoute, useRouter } from "./navigation";
import { Router, pages, publicPages, safeNext } from "./router";
import { RouteBoundary } from "./RouteBoundary";
import { Brand } from "./Brand";
import { DailyOverlays } from "./daily/EntryDrawer";
const OverviewPage = lazy(() => import("./pages/OverviewPage"));
const EntryPage = lazy(() => import("./pages/EntryPage"));
const TransactionsPage = lazy(() => import("./pages/TransactionsPage"));
const PeoplePage = lazy(() => import("./pages/PeoplePage"));
const AuthPage = lazy(() => import("./pages/AuthPage"));
const SetupPage = lazy(() => import("./pages/SetupPage"));
const Placeholder = lazy(() => import("./pages/Placeholder"));
export function guard(path: string, search: string, phase: string, signedIn: boolean) {
  const full = path + search, next = safeNext(new URLSearchParams(search).get("next"));
  if (path === "/") return "/overview";
  if (phase === "starting") return null;
  if (!signedIn) return publicPages.has(path) ? null : `/sign-in?next=${encodeURIComponent(full)}`;
  if (phase === "mfa") return path === "/mfa" ? null : `/mfa?next=${encodeURIComponent(publicPages.has(path) ? next : full)}`;
  if (path === "/reset") return null;
  if (phase === "no-business") return path === "/setup" ? null : "/setup";
  if (publicPages.has(path) || path === "/mfa") return publicPages.has(next.split("?")[0]!) || next.startsWith("/mfa") ? "/overview" : next;
  return null;
}
function ContentSkeleton() { return <div className="first-sync" aria-label="Opening your books"><Skeleton label="Loading your books" height={20} width="40%" /><Skeleton height={44} /><Skeleton height={44} /><Skeleton height={44} /></div>; }
function Application() {
  const runtime = useRuntime(), router = useRouter(), route = useRoute();
  const phase = useAppPhase(), session = useSession();
  const hasBook = useBook(b => !!b);
  const redirect = guard(route.path, route.search, phase, !!session);
  const isAuth = publicPages.has(route.path) || ["/reset", "/mfa", "/setup"].includes(route.path);
  const title = pages.find(([path]) => `/${path}` === route.path)?.[1] ?? "Page not found";
  const authTitle: Record<string, string> = { "/sign-in": "Sign in", "/sign-up": "Create account", "/verify": "Verify email", "/mfa": "Two-step verification", "/forgot": "Forgot password", "/reset": "Reset password", "/setup": "Set up your business" };
  const focusedPath = useRef<string | null>(null);
  useLayoutEffect(() => { if (redirect) router.navigate(redirect, true); }, [redirect, router]);
  useLayoutEffect(() => {
    document.title = `${isAuth ? authTitle[route.path] ?? "Shop Pro" : title} · Shop Pro`;
    if (!isAuth && focusedPath.current !== route.path) { document.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true }); router.restore(); }
    focusedPath.current = route.path;
  }, [route.key, isAuth, title, router]);
  // New sessions can be verified while the MFA view is mounted, without an org switch.
  const previousMfa = useRef(phase === "mfa");
  useEffect(() => { if (previousMfa.current && phase !== "mfa") void runtime.refresh(); previousMfa.current = phase === "mfa"; }, [phase, runtime]);
  if (isAuth) return <RouteBoundary key={route.path}><Suspense fallback={<main className="auth-layout"><section className="auth-panel"><Brand /><ContentSkeleton /></section></main>}>{route.path === "/setup" ? <SetupPage /> : <AuthPage key={route.path} />}</Suspense></RouteBoundary>;
  return <Shell title={title} onReview={review => router.navigate(`${route.path}?${new URLSearchParams({ ...Object.fromEntries(new URLSearchParams(route.search)), review })}`)}><RouteBoundary key={route.path}><div className="page-content" key={route.path}>
    {phase === "offline-first-open" ? <p className="first-open" role="status">Connect to the internet to open your books on this device for the first time</p>
      : phase === "first-sync" || phase === "starting" || !hasBook ? <ContentSkeleton />
      : <Suspense fallback={null}>{route.path === "/overview" ? <OverviewPage /> : route.path === "/entry" ? <EntryPage /> : route.path === "/transactions" ? <TransactionsPage /> : route.path === "/people" ? <PeoplePage /> : title === "Page not found" ? null : <Placeholder />}<DailyOverlays /></Suspense>}
  </div></RouteBoundary></Shell>;
}
export function App({ runtime, router }: { runtime: DataRuntime; router: Router }) {
  return <DataProvider runtime={runtime}><RouterContext.Provider value={router}><RouteBoundary><Application /></RouteBoundary></RouterContext.Provider></DataProvider>;
}

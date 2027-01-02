import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Plus, Menu as MenuIcon, Search, Moon, Sun } from "lucide-react";
import { useBook, useSession } from "../data/hooks";
import { useSignOut } from "./shell/useSignOut";
import { AccountMenu } from "./shell/AccountMenu";
import { usePhotoUrl, useProfilePhotoPath } from "../data/photos";
import { Button } from "../ui/Button";
import { Drawer } from "../ui/Drawer";
const CommandPalette = lazy(() =>
  import("../ui/CommandPalette").then(module => ({ default: module.CommandPalette })),
);
import { Brand } from "./Brand";
import { Link, useRoute, useRouter } from "./navigation";
import { useThemeToggle } from "./ThemeButton";
import { WaitingNotice, keepLocalData } from "./WaitingNotice";
import { openNewEntry, useNewEntryOpen } from "./daily/new-entry";
import { SearchHint } from "./SearchHint";
import { BusinessCard, BusinessHeader } from "./shell/BusinessHeader";
import { commandsFor } from "./shell/commands";
import { Navigation } from "./shell/Navigation";
import { ShortcutsDialog } from "./shell/ShortcutsDialog";
import { SignOutDialogs } from "./shell/SignOutDialogs";
import { useOpenCounts } from "./shell/useOpenCounts";
import { useShortcuts } from "./shell/useShortcuts";
// The New entry drawer holds the whole Quick entry form, so it loads the first time it opens.
const NewEntryHost = lazy(() => import("./daily/NewEntryDrawer"));
const todayFormat = new Intl.DateTimeFormat("en-GB", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});
/** The frame around every page: sidebar or phone top bar, header, search, and the windows that open from them. */
export function Shell({
  title,
  children,
  onReview,
}: {
  title: string;
  children: ReactNode;
  onReview?: (id: string) => void;
}) {
  const router = useRouter(),
    route = useRoute(),
    session = useSession(),
    book = useBook(b => b),
    signOut = useSignOut();
  const { dark, toggle } = useThemeToggle();
  const [drawer, setDrawer] = useState(false),
    [palette, setPalette] = useState(false),
    [keys, setKeys] = useState(false);
  const overlayRoute = useRef(route.key);
  const captureRoute = useCallback(
    (open: boolean) => {
      if (open) overlayRoute.current = router.getSnapshot().key;
    },
    [router],
  );
  const focusAfterNavigation = (event: Event) => {
    if (overlayRoute.current !== router.getSnapshot().key) {
      event.preventDefault();
      document.getElementById("page-title")?.focus({ preventScroll: true });
    }
  };
  const openPalette = useCallback(
    (open: boolean) => {
      captureRoute(open);
      setPalette(open);
    },
    [captureRoute],
  );
  const name = String(session?.user.user_metadata?.name || session?.user.email?.split("@")[0] || "Account");
  const email = session?.user.email ?? "";
  const photo = usePhotoUrl(useProfilePhotoPath(session?.user.id));
  const go = useCallback(
    (path: string) => {
      setDrawer(false);
      router.navigate(path);
    },
    [router],
  );
  const newEntryOpen = useNewEntryOpen();
  const newEntry = useCallback(() => {
    setDrawer(false); // On Quick entry the form is already open: N goes to its amount (or first item) instead.
    if (router.getSnapshot().path === "/entry") {
      document.querySelector<HTMLElement>(".qe .amt input, .qe .it-row .pick")?.focus();
      return;
    }
    openNewEntry();
  }, [router]);
  const openKeys = useCallback(() => setKeys(true), []);
  useShortcuts({ openPalette, newEntry, openKeys });
  const counts = useOpenCounts(book);
  const [scrolled, setScrolled] = useState(false),
    sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = sentinel.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setScrolled(!e!.isIntersecting));
    io.observe(node);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    void keepLocalData();
  }, []);
  const requestOut = () => {
    void signOut.requestOut();
  };
  const menus = { onOpenChange: captureRoute, onCloseAutoFocus: focusAfterNavigation, go };
  const account = (
    <AccountMenu
      {...menus}
      name={name}
      email={email}
      photo={photo}
      dark={dark}
      onTheme={toggle}
      onShortcuts={openKeys}
      onSignOut={requestOut}
      onRemove={() => {
        void signOut.requestRemove();
      }}
    />
  );
  const navigation = <Navigation counts={counts} onNavigate={() => setDrawer(false)} />;
  return (
    <div className="app-shell">
      <a className="skip-link" href="#page-title">
        Skip to content
      </a>
      <aside className="sidebar" aria-label="Workspace">
        <Link href="/overview" className="brand-link">
          <Brand />
        </Link>
        <BusinessCard {...menus} onReview={onReview} />
        <button type="button" className="nav-cta" aria-keyshortcuts="N" onClick={newEntry}>
          <Plus aria-hidden="true" />
          New entry<kbd aria-hidden="true">N</kbd>
        </button>
        {navigation}
        {account}
      </aside>
      <header className="mobile-topbar">
        <Button
          variant="ghost"
          iconOnly
          aria-label="Open navigation"
          onClick={() => {
            captureRoute(true);
            setDrawer(true);
          }}
        >
          <MenuIcon />
        </Button>
        <BusinessHeader {...menus} onReview={onReview} />
        <Button variant="ghost" iconOnly aria-label="Search" onClick={() => openPalette(true)}>
          <Search />
        </Button>
        {account}
      </header>
      <main className="workspace-content">
        <div ref={sentinel} className="scroll-sentinel" aria-hidden="true" />
        <div className={`page-header${scrolled ? " scrolled" : ""}`}>
          <div className="title-block">
            <h1 id="page-title" tabIndex={-1}>
              {title}
            </h1>
            {book && (
              <span className="today">{todayFormat.format(Date.parse(`${book.today}T00:00:00Z`))}</span>
            )}
          </div>
          <button
            type="button"
            className="desktop-search tool"
            aria-label="Search people, entries and actions"
            aria-keyshortcuts="Control+K"
            onClick={() => openPalette(true)}
          >
            <Search aria-hidden="true" />
            <span className="hint" aria-hidden="true">
              <span className="hint-a">Search</span>
              <SearchHint book={book} />
            </span>
            <kbd>Ctrl K</kbd>
          </button>
          <div id="page-actions" className="row page-actions" />
          <button
            type="button"
            className="tool icon theme-tool"
            aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
            onClick={toggle}
          >
            {dark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
          </button>
          {palette && (
            <Suspense fallback={null}>
              <CommandPalette
                open
                onOpenChange={openPalette}
                onCloseAutoFocus={focusAfterNavigation}
                items={commandsFor({ book, path: route.path, go, onTheme: toggle, onSignOut: requestOut })}
                trigger={false}
              />
            </Suspense>
          )}
        </div>
        <div className="page-body">
          <WaitingNotice />
          {signOut.error && !signOut.remove && !signOut.out && (
            <p role="alert" className="error">
              {signOut.error}
            </p>
          )}
          {children}
        </div>
      </main>
      {route.path !== "/entry" && (
        <div className="mobile-new">
          <button type="button" className="fab" onClick={newEntry}>
            <Plus aria-hidden="true" />
            New entry
          </button>
        </div>
      )}
      {newEntryOpen && (
        <Suspense fallback={null}>
          <NewEntryHost />
        </Suspense>
      )}
      {drawer && (
        <Drawer
          title="Navigation"
          onCloseAutoFocus={focusAfterNavigation}
          open={drawer}
          onOpenChange={setDrawer}
        >
          <div className="drawer-navigation">
            <Brand />
            {navigation}
          </div>
        </Drawer>
      )}
      {keys && <ShortcutsDialog onOpenChange={setKeys} />}
      <SignOutDialogs {...signOut} />
    </div>
  );
}

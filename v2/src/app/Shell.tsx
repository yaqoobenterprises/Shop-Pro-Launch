import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Home,
  Plus,
  List,
  Users,
  Package,
  ArrowDownToLine,
  ArrowUpFromLine,
  BookOpen,
  BookText,
  Network,
  TrendingUp,
  Scale,
  Settings,
  Menu as MenuIcon,
  Search,
  ChevronsUpDown,
  Moon,
  Sun,
} from "lucide-react";
import { useBook, useBusiness, useOrg, useRuntime, useSession, useSync, useWorkspace } from "../data/hooks";
import { deleteLocalStores, pendingLocalWork } from "../data/store";
import { Button } from "../ui/Button";
import { Avatar } from "../ui/Avatar";
import { usePhotoUrl, useProfilePhotoPath } from "../data/photos";
import { Menu } from "../ui/Menu";
import { Drawer } from "../ui/Drawer";
import { Dialog } from "../ui/Dialog";
import type { CommandItem } from "../ui/CommandPalette";
const CommandPalette = lazy(() =>
  import("../ui/CommandPalette").then(module => ({ default: module.CommandPalette })),
);
import { Brand } from "./Brand";
import { Link, useRoute, useRouter } from "./navigation";
import { pages } from "./router";
import { useThemeToggle } from "./ThemeButton";
import { SyncIndicator } from "./SyncIndicator";
import { WaitingNotice, keepLocalData } from "./WaitingNotice";
import { authMessage } from "./auth-errors";
import { openNewEntry, useNewEntryOpen } from "./daily/new-entry";
import { duesList, peopleSummary } from "../engine/daily-reports";
import { compare } from "../engine/indexes";
import { formatMoney } from "../lib/money";
import { describeEntry } from "./describe";
import { SearchHint } from "./SearchHint";
import { PersonAvatar } from "./PersonAvatar";
// The New entry drawer holds the whole Quick entry form, so it loads the first time it opens.
const NewEntryHost = lazy(() => import("./daily/NewEntryDrawer"));
const todayFormat = new Intl.DateTimeFormat("en-GB", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});
const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(w => w[0])
    .join("")
    .toUpperCase() || "?";
const icons = [
  Home,
  Plus,
  List,
  Users,
  Package,
  ArrowDownToLine,
  ArrowUpFromLine,
  BookText,
  BookOpen,
  Network,
  TrendingUp,
  Scale,
  Settings,
];
const shortcuts: [string, string][] = [
  ["N", "New entry"],
  ["Alt 1 to 4", "Quick entry: Sale, Expense, Payment in, Payment out"],
  ["Enter", "Quick entry: Post"],
  ["Ctrl K", "Search"],
  ["?", "Keyboard shortcuts"],
  ["Esc", "Close"],
  ["G then O", "Overview"],
  ["G then T", "Transactions"],
  ["G then P", "People"],
  ["G then L", "Ledger"],
  ["G then J", "Journal"],
  ["G then R", "Receivables"],
  ["G then A", "Chart of accounts"],
  ["G then B", "Balance sheet"],
];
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
    runtime = useRuntime(),
    session = useSession();
  const business = useBusiness(),
    org = useOrg(),
    book = useBook(b => b),
    sync = useSync(),
    workspace = useWorkspace();
  const { dark, toggle } = useThemeToggle();
  const [drawer, setDrawer] = useState(false),
    [palette, setPalette] = useState(false),
    [keys, setKeys] = useState(false);
  const [out, setOut] = useState(false),
    [remove, setRemove] = useState(false),
    [count, setCount] = useState(0);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const locked = useRef(false);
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
  const userId = session?.user.id;
  const pending = useCallback(async () => (userId ? pendingLocalWork(userId) : 0), [userId]);
  const newEntryOpen = useNewEntryOpen();
  const newEntry = useCallback(() => {
    setDrawer(false); // On Quick entry the form is already open: N goes to its amount (or first item) instead.
    if (router.getSnapshot().path === "/entry") {
      document.querySelector<HTMLElement>(".qe .amt input, .qe .it-row .pick")?.focus();
      return;
    }
    openNewEntry();
  }, [router]);
  // Open balances for the Receivables and Payables links: a count of people, not money.
  // A business still loading its books has no accounts yet, so it shows no counts.
  const counts = useMemo(() => {
    const has = (role: "receivable" | "payable") =>
      !!book && [...book.accounts.values()].some(x => x.role === role);
    return {
      receivables: has("receivable") ? duesList(book!, "receivable", book!.today).length : 0,
      payables: has("payable") ? duesList(book!, "payable", book!.today).length : 0,
    } as Record<string, number>;
  }, [book]);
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
  async function requestOut() {
    const n = await pending();
    setCount(n);
    if (n) setOut(true);
    else await finish(false);
  }
  async function requestRemove() {
    setCount(await pending());
    setError("");
    setRemove(true);
  }
  async function finish(removing: boolean) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    const id = session?.user.id;
    try {
      if (removing) {
        const n = await pending();
        setCount(n);
        if (n) return;
      }
      await runtime.auth.signOut();
      if (removing && id) {
        await deleteLocalStores(id);
        localStorage.removeItem(`v2-setup:${id}`);
      }
      setOut(false);
      setRemove(false);
    } catch (e) {
      setError(authMessage(e));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  useEffect(() => {
    if (!out && !remove) return;
    let active = true;
    const update = () => {
      void pending().then(n => {
        if (active) setCount(n);
      });
    };
    update();
    const timer = setInterval(update, 1000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [out, remove, pending, sync.pending, sync.rejected, workspace.store]);
  useEffect(() => {
    let then = 0;
    const handler = (event: KeyboardEvent) => {
      if (event.target instanceof Element && event.target.closest("input,textarea,select,[contenteditable]"))
        return;
      if (document.querySelector('[role="dialog"][data-state="open"], [role="menu"][data-state="open"]'))
        return;
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && key === "k") {
        event.preventDefault();
        openPalette(true);
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (then && Date.now() - then < 900) {
        then = 0;
        const target = (
          {
            o: "overview",
            t: "transactions",
            p: "people",
            l: "ledger",
            j: "journal",
            r: "receivables",
            a: "accounts",
            b: "balance",
          } as Record<string, string>
        )[key];
        if (target) {
          event.preventDefault();
          router.navigate(`/${target}`);
        }
        return;
      }
      if (key === "g") then = Date.now();
      if (key === "n") {
        event.preventDefault();
        newEntry();
      }
      if (key === "?") {
        event.preventDefault();
        setKeys(true);
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [router, openPalette, newEntry]);
  const account = (
    <Menu
      onOpenChange={captureRoute}
      onCloseAutoFocus={focusAfterNavigation}
      trigger={
        <button type="button" className="account-button" aria-label="Account menu">
          <Avatar name={name} src={photo} size={40} />
          <span className="account-copy">
            <strong>{name}</strong>
            <span>{email}</span>
          </span>
          <ChevronsUpDown className="account-chevron" aria-hidden="true" />
        </button>
      }
      items={[
        { label: "Settings", onSelect: () => go("/settings") },
        { label: dark ? "Light theme" : "Dark theme", onSelect: toggle },
        { label: "Keyboard shortcuts", onSelect: () => setKeys(true) },
        {
          label: "Sign out",
          onSelect: () => {
            void requestOut();
          },
        },
        {
          label: "Remove books from this computer…",
          onSelect: () => {
            void requestRemove();
          },
          danger: true,
        },
      ]}
    />
  );
  const businessHeader = (
    <div className="business-header">
      <Menu
        onOpenChange={captureRoute}
        onCloseAutoFocus={focusAfterNavigation}
        trigger={
          <button type="button" className="business-button" aria-label="Switch business" disabled={!session}>
            <strong>{business?.name ?? "Your business"}</strong>
            <ChevronsUpDown />
          </button>
        }
        items={[
          ...org.businesses.map(b => ({
            label: b.name,
            disabled: b.id === org.selected,
            onSelect: () => {
              org.select(b.id);
            },
          })),
          { label: "New business", onSelect: () => go("/setup") },
        ]}
      />
      <SyncIndicator onReview={onReview} />
    </div>
  );
  // The sidebar shows the business as a card: its initials, its name and whether the books are synced.
  const businessCard = (
    <div className="biz">
      <span className="biz-tile" aria-hidden="true">
        {initials(business?.name ?? "")}
      </span>
      {businessHeader}
    </div>
  );
  function navigation() {
    return (
      <nav className="side-nav" aria-label="Main navigation">
        {["Daily", "Books", "Results", ""].map(group => (
          <div className="nav-group" key={group}>
            {group && <div className="nav-label">{group}</div>}
            {pages.map(([path, label, g], index) => {
              if (g !== group) return null;
              const Icon = icons[index]!;
              return (
                <Link
                  key={path}
                  href={`/${path}`}
                  onClick={() => setDrawer(false)}
                  className="nav-link"
                  aria-current={route.path === `/${path}` ? "page" : undefined}
                >
                  <Icon aria-hidden="true" />
                  <span>{label}</span>
                  {counts[path] ? (
                    <span className="count" aria-label={`${counts[path]} open`}>
                      {counts[path]}
                    </span>
                  ) : null}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
    );
  }
  const commands: CommandItem[] = palette
    ? [
        ...pages.map(([path, label]) => ({
          id: path,
          label,
          group: "Go to" as const,
          onSelect: () => go(`/${path}`),
        })),
        { id: "new-entry", label: "New entry", group: "Actions", onSelect: () => openNewEntry() },
        {
          id: "new-expense",
          label: "New expense",
          group: "Actions",
          onSelect: () => openNewEntry({ kind: "expense" }),
        },
        {
          id: "transfer",
          label: "Move money between accounts",
          group: "Actions",
          onSelect: () => openNewEntry({ kind: "transfer" }),
        },
        { id: "theme", label: "Switch theme", group: "Actions", onSelect: toggle },
        {
          id: "sign-out",
          label: "Sign out",
          group: "Actions",
          onSelect: () => {
            void requestOut();
          },
        },
        ...(book ? peopleSummary(book, book.today).rows : [])
          .filter(r => !r.person.archived_at)
          .map(r => ({
            id: `person:${r.person.id}`,
            label: r.person.name,
            group: "People" as const,
            icon: <PersonAvatar person={r.person} size={24} />,
            meta:
              r.balance > 0
                ? `Owes you ${formatMoney(r.balance, { rs: true })}`
                : r.balance < 0
                  ? `You owe ${formatMoney(-r.balance, { rs: true })}`
                  : undefined,
            onSelect: () => go(`/people?id=${encodeURIComponent(r.person.id)}`),
          })),
        // The latest 300 entries: search by what it was, its number, its note or its amount.
        ...(book
          ? [...book.entries.values()]
              .filter(e => !e.deleted_at && e.kind !== "close")
              .sort(compare)
              .slice(-300)
              .reverse()
          : []
        ).map(e => {
          const d = describeEntry(book!, e);
          return {
            id: `entry:${e.id}`,
            label: `${d.title}${e.memo && e.memo !== d.title ? `, ${e.memo}` : ""}${d.who ? ` · ${d.who}` : ""}`,
            group: "Entries" as const,
            meta: `${e.no ? `#${e.no}` : "Pending"} · ${formatMoney(d.flow === "out" ? -d.amount : d.amount, { sign: d.flow !== "none" })}`,
            onSelect: () => go(`${route.path}?view=${encodeURIComponent(e.id)}`),
          };
        }),
        ...[...(book?.accounts.values() ?? [])]
          .filter(a => !a.archived_at)
          .map(a => ({
            id: `account:${a.id}`,
            label: `${a.code} · ${a.name}`,
            group: "Accounts" as const,
            onSelect: () => go(`/ledger?account=${encodeURIComponent(a.id)}`),
          })),
      ]
    : [];
  return (
    <div className="app-shell">
      <a className="skip-link" href="#page-title">
        Skip to content
      </a>
      <aside className="sidebar" aria-label="Workspace">
        <Link href="/overview" className="brand-link">
          <Brand />
        </Link>
        {businessCard}
        <button type="button" className="nav-cta" aria-keyshortcuts="N" onClick={newEntry}>
          <Plus aria-hidden="true" />
          New entry<kbd aria-hidden="true">N</kbd>
        </button>
        {navigation()}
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
        {businessHeader}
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
                items={commands}
                trigger={false}
              />
            </Suspense>
          )}
        </div>
        <div className="page-body">
          <WaitingNotice />
          {error && !remove && !out && (
            <p role="alert" className="error">
              {error}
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
            {navigation()}
          </div>
        </Drawer>
      )}
      {keys && (
        <Dialog title="Keyboard shortcuts" open={keys} onOpenChange={setKeys}>
          <dl className="shortcut-list">
            {shortcuts.map(([key, label]) => (
              <div key={key}>
                <dt>{label}</dt>
                <dd>
                  <kbd>{key}</kbd>
                </dd>
              </div>
            ))}
          </dl>
        </Dialog>
      )}
      {out && (
        <Dialog
          title="Sign out?"
          description={`${count} entries haven't been sent yet. They stay on this computer and send when you sign in again.`}
          open={out}
          onOpenChange={setOut}
          footer={
            <>
              <Button onClick={() => setOut(false)} disabled={busy}>
                Cancel
              </Button>
              <Button
                variant="primary"
                loading={busy}
                onClick={() => {
                  void finish(false);
                }}
              >
                Sign out
              </Button>
            </>
          }
        >
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </Dialog>
      )}
      {remove && (
        <Dialog
          title="Remove your books from this computer?"
          description="They stay safe online. You'll need internet to open them here again."
          open={remove}
          onOpenChange={setRemove}
          footer={
            <>
              <Button onClick={() => setRemove(false)} disabled={busy}>
                Cancel
              </Button>
              <Button
                variant="danger"
                loading={busy}
                disabled={count > 0}
                onClick={() => {
                  void finish(true);
                }}
              >
                Remove and sign out
              </Button>
            </>
          }
        >
          {count > 0 && (
            <p role="status">{count} entries haven't been sent yet. Connect to the internet first.</p>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </Dialog>
      )}
    </div>
  );
}

import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Home, Plus, List, Users, Package, ArrowDownToLine, ArrowUpFromLine, BookOpen, BookText, Network, TrendingUp, Scale, Settings, Menu as MenuIcon, Search, ChevronsUpDown } from "lucide-react";
import { useBook, useBusiness, useOrg, useRuntime, useSession, useSync, useWorkspace } from "../data/hooks";
import { deleteLocalStores, pendingLocalWork } from "../data/store";
import { Button } from "../ui/Button";
import { Avatar } from "../ui/Avatar";
import { usePhotoUrl, useProfilePhotoPath } from "../data/photos";
import { Menu } from "../ui/Menu";
import { Drawer } from "../ui/Drawer";
import { Dialog } from "../ui/Dialog";
import type { CommandItem } from "../ui/CommandPalette";
const CommandPalette = lazy(() => import("../ui/CommandPalette").then(module => ({ default: module.CommandPalette })));
import { Brand } from "./Brand";
import { Link, useRoute, useRouter } from "./navigation";
import { pages } from "./router";
import { useThemeToggle } from "./ThemeButton";
import { SyncIndicator } from "./SyncIndicator";
import { authMessage } from "./auth-errors";
const icons = [Home, Plus, List, Users, Package, ArrowDownToLine, ArrowUpFromLine, BookText, BookOpen, Network, TrendingUp, Scale, Settings];
const shortcuts: [string, string][] = [["N", "New entry"], ["Ctrl K", "Search"], ["?", "Keyboard shortcuts"], ["Esc", "Close"], ["G then O", "Overview"], ["G then T", "Transactions"], ["G then P", "People"], ["G then L", "Ledger"], ["G then J", "Journal"], ["G then R", "Receivables"], ["G then A", "Chart of accounts"], ["G then B", "Balance sheet"]];
export function Shell({ title, children, onReview }: { title: string; children: ReactNode; onReview?: (id: string) => void }) {
  const router = useRouter(), route = useRoute(), runtime = useRuntime(), session = useSession();
  const business = useBusiness(), org = useOrg(), book = useBook(b => b), sync = useSync(), workspace = useWorkspace();
  const { dark, toggle } = useThemeToggle();
  const [drawer, setDrawer] = useState(false), [palette, setPalette] = useState(false), [keys, setKeys] = useState(false);
  const [out, setOut] = useState(false), [remove, setRemove] = useState(false), [count, setCount] = useState(0);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const locked = useRef(false);
  const overlayRoute = useRef(route.key);
  const captureRoute = useCallback((open: boolean) => { if (open) overlayRoute.current = router.getSnapshot().key; }, [router]);
  const focusAfterNavigation = (event: Event) => {
    if (overlayRoute.current !== router.getSnapshot().key) {
      event.preventDefault(); document.getElementById("page-title")?.focus({ preventScroll: true });
    }
  };
  const openPalette = useCallback((open: boolean) => { captureRoute(open); setPalette(open); }, [captureRoute]);
  const name = String(session?.user.user_metadata?.name || session?.user.email?.split("@")[0] || "Account");
  const email = session?.user.email ?? "";
  const photo = usePhotoUrl(useProfilePhotoPath(session?.user.id));
  const go = useCallback((path: string) => { setDrawer(false); router.navigate(path); }, [router]);
  const pending = async () => session ? pendingLocalWork(session.user.id) : 0;
  const newEntryVariant = ["/entry", "/people", "/items", "/journal", "/accounts"].includes(route.path) ? "secondary" : "primary";
  async function requestOut() { const n = await pending(); setCount(n); if (n) setOut(true); else await finish(false); }
  async function requestRemove() { setCount(await pending()); setError(""); setRemove(true); }
  async function finish(removing: boolean) {
    if (locked.current) return;
    locked.current = true; setBusy(true); setError("");
    const id = session?.user.id;
    try {
      if (removing) { const n = await pending(); setCount(n); if (n) return; }
      await runtime.auth.signOut();
      if (removing && id) { await deleteLocalStores(id); localStorage.removeItem(`v2-setup:${id}`); }
      setOut(false); setRemove(false);
    } catch (e) { setError(authMessage(e)); }
    finally { locked.current = false; setBusy(false); }
  }
  useEffect(() => {
    if (!out && !remove) return;
    let active = true;
    const update = () => { void pending().then(n => { if (active) setCount(n); }); };
    update(); const timer = setInterval(update, 1000);
    return () => { active = false; clearInterval(timer); };
  }, [out, remove, sync.pending, sync.rejected, workspace.store]);
  useEffect(() => {
    let then = 0;
    const handler = (event: KeyboardEvent) => {
      if (event.target instanceof Element && event.target.closest("input,textarea,select,[contenteditable]")) return;
      if (document.querySelector('[role="dialog"][data-state="open"], [role="menu"][data-state="open"]')) return;
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && key === "k") { event.preventDefault(); openPalette(true); return; }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (then && Date.now() - then < 900) {
        then = 0;
        const target = ({ o: "overview", t: "transactions", p: "people", l: "ledger", j: "journal", r: "receivables", a: "accounts", b: "balance" } as Record<string, string>)[key];
        if (target) { event.preventDefault(); router.navigate(`/${target}`); } return;
      }
      if (key === "g") then = Date.now();
      if (key === "n") { event.preventDefault(); router.navigate("/entry"); }
      if (key === "?") { event.preventDefault(); setKeys(true); }
    };
    document.addEventListener("keydown", handler); return () => document.removeEventListener("keydown", handler);
  }, [router, openPalette]);
  const account = <Menu onOpenChange={captureRoute} onCloseAutoFocus={focusAfterNavigation} trigger={<button type="button" className="account-button" aria-label="Account menu"><Avatar name={name} src={photo} /><span className="account-copy"><strong>{name}</strong><span>{email}</span></span></button>} items={[
    { label: "Settings", onSelect: () => go("/settings") },
    { label: dark ? "Light theme" : "Dark theme", onSelect: toggle },
    { label: "Keyboard shortcuts", onSelect: () => setKeys(true) },
    { label: "Sign out", onSelect: () => { void requestOut(); } },
    { label: "Remove books from this computer…", onSelect: () => { void requestRemove(); }, danger: true },
  ]} />;
  const businessHeader = <div className="business-header"><Menu onOpenChange={captureRoute} onCloseAutoFocus={focusAfterNavigation} trigger={<button type="button" className="business-button" aria-label="Switch business" disabled={!session}><strong>{business?.name ?? "Your business"}</strong><ChevronsUpDown /></button>} items={[
    ...org.businesses.map(b => ({ label: b.name, disabled: b.id === org.selected, onSelect: () => { org.select(b.id); } })),
    { label: "New business", onSelect: () => go("/setup") },
  ]} /><SyncIndicator onReview={onReview} /></div>;
  function navigation() { return <nav className="side-nav" aria-label="Main navigation">{["Daily", "Books", "Results", ""].map(group => <div className="nav-group" key={group}>{group && <div className="nav-label">{group}</div>}{pages.map(([path, label, g], index) => { if (g !== group) return null; const Icon = icons[index]!; return <Link key={path} href={`/${path}`} onClick={() => setDrawer(false)} className="nav-link" aria-current={route.path === `/${path}` ? "page" : undefined}><Icon aria-hidden="true" />{label}</Link>; })}</div>)}</nav>; }
  const commands: CommandItem[] = palette ? [
    ...pages.map(([path, label]) => ({ id: path, label, group: "Go to" as const, onSelect: () => go(`/${path}`) })),
    { id: "new-entry", label: "New entry", group: "Actions", onSelect: () => go("/entry") },
    { id: "theme", label: "Switch theme", group: "Actions", onSelect: toggle },
    { id: "sign-out", label: "Sign out", group: "Actions", onSelect: () => { void requestOut(); } },
    ...[...(book?.people.values() ?? [])].filter(p => !p.archived_at).map(p => ({ id: `person:${p.id}`, label: p.name, group: "People" as const, onSelect: () => go(`/people?id=${encodeURIComponent(p.id)}`) })),
    ...[...(book?.accounts.values() ?? [])].filter(a => !a.archived_at).map(a => ({ id: `account:${a.id}`, label: `${a.code} · ${a.name}`, group: "Accounts" as const, onSelect: () => go(`/ledger?account=${encodeURIComponent(a.id)}`) })),
  ] : [];
  return <div className="app-shell"><a className="skip-link" href="#page-title">Skip to content</a>
    <aside className="sidebar" aria-label="Workspace"><Link href="/overview" className="brand-link"><Brand /></Link>{businessHeader}<Button variant={newEntryVariant} onClick={() => go("/entry")}><Plus />New entry</Button>{navigation()}{account}</aside>
    <header className="mobile-topbar"><Button variant="ghost" iconOnly aria-label="Open navigation" onClick={() => { captureRoute(true); setDrawer(true); }}><MenuIcon /></Button>{businessHeader}<Button variant="ghost" iconOnly aria-label="Search" onClick={() => openPalette(true)}><Search /></Button>{account}</header>
    <main className="workspace-content"><div className="page-header"><h1 id="page-title" tabIndex={-1}>{title}</h1><button type="button" className="desktop-search" aria-label="Search" aria-keyshortcuts="Control+K" onClick={() => openPalette(true)}><Search aria-hidden="true" /><span>Search</span><kbd>Ctrl K</kbd></button><div id="page-actions" className="row page-actions" />{palette && <Suspense fallback={null}><CommandPalette open onOpenChange={openPalette} onCloseAutoFocus={focusAfterNavigation} items={commands} trigger={false} /></Suspense>}</div><div className="page-body">{error && !remove && !out && <p role="alert" className="error">{error}</p>}{children}</div></main>
    {route.path !== "/entry" && <div className="mobile-new"><Button variant={newEntryVariant} onClick={() => go("/entry")}><Plus />New entry</Button></div>}
    {drawer && <Drawer title="Navigation" onCloseAutoFocus={focusAfterNavigation} open={drawer} onOpenChange={setDrawer}><div className="drawer-navigation"><Brand />{navigation()}</div></Drawer>}
    {keys && <Dialog title="Keyboard shortcuts" open={keys} onOpenChange={setKeys}><dl className="shortcut-list">{shortcuts.map(([key, label]) => <div key={key}><dt>{label}</dt><dd><kbd>{key}</kbd></dd></div>)}</dl></Dialog>}
    {out && <Dialog title="Sign out?" description={`${count} entries haven't been sent yet. They stay on this computer and send when you sign in again.`} open={out} onOpenChange={setOut} footer={<><Button onClick={() => setOut(false)} disabled={busy}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => { void finish(false); }}>Sign out</Button></>}>{error && <p className="error" role="alert">{error}</p>}</Dialog>}
    {remove && <Dialog title="Remove your books from this computer?" description="They stay safe online. You'll need internet to open them here again." open={remove} onOpenChange={setRemove} footer={<><Button onClick={() => setRemove(false)} disabled={busy}>Cancel</Button><Button variant="danger" loading={busy} disabled={count > 0} onClick={() => { void finish(true); }}>Remove and sign out</Button></>}>{count > 0 && <p role="status">{count} entries haven't been sent yet. Connect to the internet first.</p>}{error && <p className="error" role="alert">{error}</p>}</Dialog>}
  </div>;
}

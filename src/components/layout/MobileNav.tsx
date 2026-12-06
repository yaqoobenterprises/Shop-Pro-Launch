import React, { useEffect, useState } from "react";
import { MoreHorizontal, LockKeyhole, PlusCircle, ClipboardList, Banknote, ChartNoAxesCombined, FileClock } from "lucide-react";
import { Wordmark } from "../common/Wordmark";
import { useApp } from "../../context/AppContext";
import { useAuth } from "../../context/AuthContext";
import { navigation } from "./navigation";
import { Sheet, SheetContent, SheetTitle, SheetDescription, SheetTrigger } from "../ui/sheet";
import { WORKSPACE_NAVIGATION } from '../../lib/workspaceRouting';
import { BusinessShortcuts, BUSINESS_RECORD_TABS } from './BusinessShortcuts';

export const MobileNav: React.FC = () => {
  const { currentView, setCurrentView, booksActive } = useApp();
  const { lock, hasPinSetup, user } = useAuth();
  const [open, setOpen] = useState(false);
  const [bookTab, setBookTab] = useState(() => new URLSearchParams(window.location.search).get('tab') || 'sale');
  useEffect(() => {
    const restore = () => setBookTab(new URLSearchParams(window.location.search).get('tab') || 'sale');
    window.addEventListener(WORKSPACE_NAVIGATION, restore); window.addEventListener('popstate', restore);
    return () => { window.removeEventListener(WORKSPACE_NAVIGATION, restore); window.removeEventListener('popstate', restore); };
  }, []);
  const primary = navigation.filter(n => ["dashboard", "chat", "sales", "accounts"].includes(n.id));
  const manager = user?.role === 'OWNER' || user?.role === 'MANAGER';
  const bookLinks = [
    { tab: 'sale', label: 'Sale', Icon: PlusCircle }, { tab: 'jobs', label: 'Jobs', Icon: ClipboardList },
    { tab: 'payment', label: 'Payments', Icon: Banknote },
    { tab: manager ? 'reports' : 'drafts', label: manager ? 'Reports' : 'Drafts', Icon: manager ? ChartNoAxesCombined : FileClock },
  ];
  const primarySelected = booksActive ? currentView === 'books' && bookLinks.some(link => link.tab === bookTab) : primary.some(item => item.id === currentView);
  return <nav className="sp-mobile-nav" aria-label="Mobile navigation">
    {booksActive ? bookLinks.map(({ tab, label, Icon }) => <button key={tab} type="button" aria-current={currentView === 'books' && bookTab === tab ? 'page' : undefined} onClick={() => setCurrentView('books', tab)}><Icon size={20} /><span>{label}</span></button>) : primary.map(({ id, label, icon: Icon }) => <button key={id} type="button" aria-current={id === currentView ? "page" : undefined} onClick={() => setCurrentView(id)}><Icon size={20} /><span>{label}</span></button>)}
    <Sheet open={open} onOpenChange={setOpen}><SheetTrigger asChild><button type="button" aria-label="More navigation options" aria-current={primarySelected ? undefined : "page"}><MoreHorizontal size={20} /><span>More</span></button></SheetTrigger><SheetContent side="left" className="w-[min(320px,90vw)] overflow-y-auto">
      <SheetTitle className="flex items-center gap-2"><Wordmark /></SheetTitle><SheetDescription className="sr-only">Navigation</SheetDescription>
      <div className="sp-mobile-menu"><BusinessShortcuts onNavigate={() => setOpen(false)} />{navigation.map(({ id, label, icon: Icon }) => <button type="button" key={id} aria-current={id === currentView && (id !== 'books' || !BUSINESS_RECORD_TABS.includes(bookTab)) ? "page" : undefined} onClick={() => { setCurrentView(id); setOpen(false); }}><Icon size={19} />{label}</button>)}{hasPinSetup && <button type="button" onClick={() => { setOpen(false); lock(); }}><LockKeyhole size={19} />Lock register</button>}</div>
    </SheetContent></Sheet>
  </nav>;
};

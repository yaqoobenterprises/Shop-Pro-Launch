import React, { useState } from "react";
import { MoreHorizontal, LockKeyhole, PlusCircle, ClipboardList, Banknote, ChartNoAxesCombined, FileClock } from "lucide-react";
import { Wordmark } from "../common/Wordmark";
import { useApp } from "../../context/AppContext";
import { useAuth } from "../../context/AuthContext";
import { navigation } from "./navigation";
import { Sheet, SheetContent, SheetTitle, SheetDescription, SheetTrigger } from "../ui/sheet";
import { FinanceNavigation } from './FinanceNavigation';
import { financeLinks } from './businessSections';
import { useBusinessTab } from '../../hooks/useBusinessTab';

export const MobileNav: React.FC = () => {
  const { currentView, setCurrentView, booksActive } = useApp();
  const { lock, hasPinSetup, user, isDemoMode } = useAuth();
  const [open, setOpen] = useState(false);
  const bookTab = useBusinessTab();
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
      <div className="sp-mobile-menu">{!isDemoMode && [...new Set(financeLinks(user?.role,booksActive).map(link=>link.group))].map(group=><section key={group} className="sp-nav-group"><h2 className="sp-nav-label">{group}</h2><FinanceNavigation group={group} onNavigate={()=>setOpen(false)} /></section>)}{navigation.filter(item=>!booksActive||['ai','settings'].includes(item.id)).map(({ id, label, icon: Icon }) => <button type="button" key={id} aria-current={id === currentView ? "page" : undefined} onClick={() => { setCurrentView(id,id==='books'?'setup':undefined); setOpen(false); }}><Icon size={19} />{id==='books'?'Shop setup':label}</button>)}{booksActive&&<details className="sp-history-nav"><summary>Historical cashbook</summary>{navigation.filter(item=>['dashboard','chat','sales','accounts','reports'].includes(item.id)).map(({id,label,icon:Icon})=><button key={id} type="button" aria-label={`Historical ${label.toLowerCase()}`} onClick={()=>{setCurrentView(id);setOpen(false);}}><Icon size={19}/>{label}</button>)}</details>}{hasPinSetup && <button type="button" onClick={() => { setOpen(false); lock(); }}><LockKeyhole size={19} />Lock register</button>}</div>
    </SheetContent></Sheet>
  </nav>;
};

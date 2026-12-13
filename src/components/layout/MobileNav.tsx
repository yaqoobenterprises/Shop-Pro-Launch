import React, { useState } from "react";
import { MoreHorizontal, LockKeyhole, Plus } from "lucide-react";
import { Wordmark } from "../common/Wordmark";
import { useApp } from "../../context/AppContext";
import { useAuth } from "../../context/AuthContext";
import { useWorkspaceNavigation } from "./navigation";
import { Sheet, SheetContent, SheetTitle, SheetDescription, SheetTrigger } from "../ui/sheet";

export const MobileNav: React.FC = () => {
  const navigation = useWorkspaceNavigation();
  const { currentView, setCurrentView, startNewEntry } = useApp();
  const { lock, hasPinSetup } = useAuth();
  const [open, setOpen] = useState(false);
  const primary = navigation.filter(n => ["dashboard", "chat", "sales", "accounts"].includes(n.id));
  return <nav className="sp-mobile-nav" aria-label="Mobile navigation">
    {primary.map(({ id, label, icon: Icon }) => <button key={id} type="button" aria-current={id === currentView ? "page" : undefined} onClick={() => setCurrentView(id)}><Icon size={20} /><span>{label}</span></button>)}
    <Sheet open={open} onOpenChange={setOpen}><SheetTrigger asChild><button type="button" aria-label="More navigation options" aria-current={primary.some(item => item.id === currentView) ? undefined : "page"}><MoreHorizontal size={20} /><span>More</span></button></SheetTrigger><SheetContent side="left" className="w-[min(320px,90vw)] overflow-y-auto">
      <SheetTitle className="flex items-center gap-2"><Wordmark /></SheetTitle><SheetDescription className="sr-only">Navigation</SheetDescription>
      <div className="sp-mobile-menu"><button type="button" onClick={() => { setOpen(false); startNewEntry(); }}><Plus size={19} />New entry</button>{navigation.map(({ id, label, icon: Icon }) => <button type="button" key={id} aria-current={id === currentView ? "page" : undefined} onClick={() => { setCurrentView(id); setOpen(false); }}><Icon size={19} />{label}</button>)}{hasPinSetup && <button type="button" onClick={() => { setOpen(false); lock(); }}><LockKeyhole size={19} />Lock register</button>}</div>
    </SheetContent></Sheet>
  </nav>;
};

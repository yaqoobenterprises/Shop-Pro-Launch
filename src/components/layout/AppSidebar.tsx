import React, { useState } from "react";
import { PanelLeftClose, PanelLeftOpen, Plus, Store } from "lucide-react";
import { useApp } from "../../context/AppContext";
import { useAuth } from "../../context/AuthContext";
import { navigation } from "./navigation";
import { Wordmark } from "../common/Wordmark";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import { FinanceNavigation } from './FinanceNavigation';
import { financeLinks } from './businessSections';
import { useBusinessTab } from '../../hooks/useBusinessTab';

export function AppSidebar() {
  const { currentView, setCurrentView, startNewEntry, booksActive } = useApp();
  const { organization, user, isDemoMode } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const bookTab = useBusinessTab();
  const integrated = booksActive && !isDemoMode;
  const entries = navigation.filter(item => !integrated || ['ai','settings'].includes(item.id));
  const links = isDemoMode ? [] : financeLinks(user?.role, booksActive);
  const groups = ['Workspace','Stock & contacts','Accounting','Insights','Manage'].filter(group => entries.some(item => item.group === group) || links.some(item => item.group === group));
  const selected = (id: string) => id === currentView && id !== 'books';
  return <aside className="sp-sidebar" data-collapsed={collapsed} aria-label="Workspace sidebar">
    <div className="sp-sidebar-identity">
      {!collapsed && <button type="button" className="sp-sidebar-wordmark" onClick={() => setCurrentView(integrated ? 'books' : 'dashboard', integrated ? (user?.role === 'CASHIER' ? 'sale' : 'overview') : undefined)} aria-label="Shop Pro overview"><Wordmark /></button>}
      <button className="sp-sidebar-toggle icon-button" type="button" aria-label={collapsed ? "Expand navigation" : "Minimize navigation"} aria-expanded={!collapsed} onClick={() => setCollapsed(value => !value)}>{collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}</button>
    </div>
    <button className="sp-new-entry" type="button" onClick={startNewEntry} aria-label={integrated ? 'New sale' : 'New entry'} aria-current={integrated && currentView === 'books' && bookTab === 'sale' ? 'page' : undefined}><Plus size={19} />{!collapsed && <span>{integrated ? 'New sale' : 'New entry'}</span>}</button>
    <nav className="sp-sidebar-nav" aria-label="Main navigation">
      {groups.map(group => <div key={group} className="sp-nav-group">
        {!collapsed && <span className="sp-nav-label">{group}</span>}
        <FinanceNavigation group={group} collapsed={collapsed} />
        {entries.filter(item => item.group === group).map(({ id, label, icon: Icon }) => <Tooltip key={id}><TooltipTrigger asChild><button type="button" title={label} aria-label={label} aria-current={selected(id) || (id === 'books' && currentView === 'books') ? "page" : undefined} onClick={() => setCurrentView(id, id === 'books' ? 'setup' : undefined)}>{selected(id) && <i className="sp-nav-active" aria-hidden="true" />}<Icon size={20} aria-hidden="true" />{!collapsed && <span>{id === 'books' ? 'Shop setup' : label}</span>}</button></TooltipTrigger>{collapsed && <TooltipContent side="right">{label}</TooltipContent>}</Tooltip>)}
      </div>)}
      {integrated && <details className="sp-history-nav"><summary aria-label="Historical cashbook">{collapsed ? 'Past' : 'Historical cashbook'}</summary>{navigation.filter(item => ['dashboard','chat','sales','accounts','reports'].includes(item.id)).map(({id,label,icon:Icon}) => <button key={id} type="button" aria-label={`Historical ${label.toLowerCase()}`} aria-current={currentView === id ? 'page' : undefined} onClick={()=>setCurrentView(id)}><Icon size={18} aria-hidden="true" />{!collapsed && <span>{label}</span>}</button>)}</details>}
    </nav>
    <div className="sp-sidebar-shop" title={organization.name}><Store size={19} aria-hidden="true" />{!collapsed && <strong>{organization.name || "Your shop"}</strong>}</div>
  </aside>;
}

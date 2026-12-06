import React, { useState } from "react";
import { PanelLeftClose, PanelLeftOpen, Plus, Store } from "lucide-react";
import { useApp } from "../../context/AppContext";
import { useAuth } from "../../context/AuthContext";
import { navigation } from "./navigation";
import { Wordmark } from "../common/Wordmark";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import { BusinessShortcuts, BUSINESS_RECORD_TABS } from './BusinessShortcuts';
import { useBusinessTab } from '../../hooks/useBusinessTab';

export function AppSidebar() {
  const { currentView, setCurrentView, startNewEntry, booksActive } = useApp();
  const { organization } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const bookTab = useBusinessTab();
  const entries = navigation.map(item => booksActive && ['dashboard', 'chat', 'sales', 'accounts', 'reports'].includes(item.id) ? { ...item, group: 'History' } : item);
  const selected = (id: string) => id === currentView && (id !== 'books' || !booksActive || !BUSINESS_RECORD_TABS.includes(bookTab));
  return <aside className="sp-sidebar" data-collapsed={collapsed} aria-label="Workspace sidebar">
    <div className="sp-sidebar-identity">
      {!collapsed && <button type="button" className="sp-sidebar-wordmark" onClick={() => setCurrentView("dashboard")} aria-label="Shop Pro overview"><Wordmark /></button>}
      <Store className="sp-sidebar-compact-brand" size={25} aria-hidden="true" />
      <button className="sp-sidebar-toggle icon-button" type="button" aria-label={collapsed ? "Expand navigation" : "Minimize navigation"} aria-expanded={!collapsed} onClick={() => setCollapsed(value => !value)}>{collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}</button>
    </div>
    <button className="sp-new-entry" type="button" onClick={startNewEntry} aria-label="New entry"><Plus size={19} />{!collapsed && <span>New entry</span>}</button>
    <nav className="sp-sidebar-nav" aria-label="Main navigation">
      {(booksActive ? ["Workspace", "History", "Insights", "Manage"] : ["Workspace", "Insights", "Manage"]).map(group => <div key={group} className="sp-nav-group">
        {!collapsed && <span className="sp-nav-label">{group}</span>}
        {entries.filter(item => item.group === group).map(({ id, label, icon: Icon }) => <Tooltip key={id}><TooltipTrigger asChild><button type="button" title={label} aria-label={label} aria-current={selected(id) ? "page" : undefined} onClick={() => setCurrentView(id)}>{selected(id) && <i className="sp-nav-active" aria-hidden="true" />}<Icon size={20} aria-hidden="true" />{!collapsed && <span>{label}</span>}</button></TooltipTrigger>{collapsed && <TooltipContent side="right">{label}</TooltipContent>}</Tooltip>)}
        {group === 'Workspace' && <BusinessShortcuts collapsed={collapsed} />}
      </div>)}
    </nav>
    <div className="sp-sidebar-shop" title={organization.name}><Store size={19} aria-hidden="true" />{!collapsed && <strong>{organization.name || "Your shop"}</strong>}</div>
  </aside>;
}

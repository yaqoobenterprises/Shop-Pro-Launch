import React, { useState } from "react";
import { PanelLeftClose, PanelLeftOpen, Plus, Store } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useApp } from "../../context/AppContext";
import { useAuth } from "../../context/AuthContext";
import { useWorkspaceNavigation } from "./navigation";
import { Wordmark } from "../common/Wordmark";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";

export function AppSidebar() {
  const navigation = useWorkspaceNavigation();
  const { currentView, setCurrentView, startNewEntry } = useApp();
  const { organization } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const reduced = useReducedMotion();
  return <motion.aside initial={false} className="sp-sidebar" data-collapsed={collapsed} animate={{ width: collapsed ? 68 : 212 }} transition={{ duration: reduced ? 0 : .18 }} aria-label="Workspace sidebar">
    <div className="sp-sidebar-identity">
      {!collapsed && <button type="button" className="sp-sidebar-wordmark" onClick={() => setCurrentView("dashboard")} aria-label="Shop Pro overview"><Wordmark /></button>}
      <Store className="sp-sidebar-compact-brand" size={25} aria-hidden="true" />
      <button className="sp-sidebar-toggle icon-button" type="button" aria-label={collapsed ? "Expand navigation" : "Minimize navigation"} aria-expanded={!collapsed} onClick={() => setCollapsed(value => !value)}>{collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}</button>
    </div>
    {!collapsed && <div className="sp-sidebar-shop"><Store size={16} aria-hidden="true" /><strong title={organization.name}>{organization.name || "Your shop"}</strong></div>}
    <button className="sp-new-entry" type="button" onClick={() => startNewEntry()} aria-label="New entry"><Plus size={19} />{!collapsed && <span>New entry</span>}</button>
    <nav className="sp-sidebar-nav" aria-label="Main navigation">
      {[...new Set(navigation.map(item => item.group))].map(group => <div key={group} className="sp-nav-group">
        {!collapsed && <span className="sp-nav-label">{group}</span>}
        {navigation.filter(item => item.group === group).map(({ id, label, icon: Icon }) => <Tooltip key={id}><TooltipTrigger asChild><button type="button" title={label} aria-label={label} aria-current={id === currentView ? "page" : undefined} onClick={() => setCurrentView(id)}>{id === currentView && <motion.i className="sp-nav-active" layoutId={reduced ? undefined : "workspace-navigation"} transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 400, damping: 32 }} aria-hidden="true" />}<Icon size={20} aria-hidden="true" />{!collapsed && <span>{label}</span>}</button></TooltipTrigger>{collapsed && <TooltipContent side="right">{label}</TooltipContent>}</Tooltip>)}
      </div>)}
    </nav>
  </motion.aside>;
}

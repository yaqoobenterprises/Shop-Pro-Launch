import React from "react";
import { Plus, Store } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useApp } from "../../context/AppContext";
import { useWorkspaceNavigation } from "./navigation";
import { Wordmark } from "../common/Wordmark";
import { ProfileMenu } from "./ProfileMenu";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";

export function AppSidebar() {
  const navigation = useWorkspaceNavigation();
  const { currentView, setCurrentView, startNewEntry } = useApp();
  const reduced = useReducedMotion();
  return <motion.aside initial={false} className="sp-sidebar" style={{ width: 216 }} aria-label="Workspace sidebar">
    <div className="sp-sidebar-identity">
      <button type="button" className="sp-sidebar-wordmark" onClick={() => setCurrentView("dashboard")} aria-label="Shop Pro overview"><Wordmark /></button>
      <Store className="sp-sidebar-compact-brand" size={25} aria-hidden="true" />
    </div>
    <button className="sp-new-entry" type="button" onClick={startNewEntry} aria-label="New entry"><Plus size={19} /><span>New entry</span></button>
    <nav className="sp-sidebar-nav" aria-label="Main navigation">
      {["Workspace", "Insights"].map(group => <div key={group} className="sp-nav-group">
        <span className="sp-nav-label">{group}</span>
        {navigation.filter(item => item.group === group).map(({ id, label, icon: Icon }) => <Tooltip key={id}><TooltipTrigger asChild><button type="button" title={label} aria-label={label} aria-current={id === currentView ? "page" : undefined} onClick={() => setCurrentView(id)}>{id === currentView && <motion.i className="sp-nav-active" layoutId={reduced ? undefined : "workspace-navigation"} transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 400, damping: 32 }} aria-hidden="true" />}<Icon size={20} aria-hidden="true" /><span>{label}</span></button></TooltipTrigger><TooltipContent side="right">{label}</TooltipContent></Tooltip>)}
      </div>)}
    </nav>
    <div className="sp-sidebar-account"><ProfileMenu /></div>
  </motion.aside>;
}

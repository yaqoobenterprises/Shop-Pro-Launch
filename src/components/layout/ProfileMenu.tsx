import { useState } from "react";
import { LogOut, Settings2 } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useApp } from "../../context/AppContext";
import { useI18n } from "../../i18n";
import { getProfileDisplayName } from "../../lib/profileDisplay";
import { UserAvatar } from "../common/UserAvatar";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "../ui/dropdown-menu";

export function ProfileMenu({ mobile = false, onNavigate }: { mobile?: boolean; onNavigate?: () => void }) {
  const { user, organization, isDemoMode, signOut, exitDemoMode } = useAuth();
  const { setCurrentView } = useApp();
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const name = getProfileDisplayName(user, organization.owner_name, t("header.owner"));
  const openSettings = () => {
    if (isDemoMode) return;
    setExpanded(false);
    onNavigate?.();
    setCurrentView("settings");
  };
  const logout = () => {
    setExpanded(false);
    onNavigate?.();
    void (isDemoMode ? exitDemoMode() : signOut());
  };
  const profile = <><UserAvatar key={user?.avatar_url || name} src={user?.avatar_url} name={name} size="sm" /><span className="sp-account-name">{name}</span></>;
  const logoutLabel = isDemoMode ? t("header.exitDemoSandbox") : t("header.logout");
  if (mobile) return <>
    <button type="button" className="sp-account-trigger" aria-label={t("header.openAccountMenu")} aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>{profile}</button>
    {expanded && <div className="sp-mobile-account-actions">
      {!isDemoMode && <button type="button" onClick={openSettings}><Settings2 size={18} aria-hidden="true" />{t("nav.settings")}</button>}
      <button type="button" onClick={logout}><LogOut size={18} aria-hidden="true" />{logoutLabel}</button>
    </div>}
  </>;
  return <DropdownMenu>
    <DropdownMenuTrigger asChild><button type="button" className="sp-account-trigger" aria-label={t("header.openAccountMenu")}>{profile}</button></DropdownMenuTrigger>
    <DropdownMenuContent side="top" align="start" sideOffset={8} className="sp-account-menu" onCloseAutoFocus={event => { if (document.getElementById("settings-main-content")) event.preventDefault(); }}>
      {!isDemoMode && <DropdownMenuItem onSelect={openSettings}><Settings2 />{t("nav.settings")}</DropdownMenuItem>}
      <DropdownMenuItem onSelect={logout}><LogOut />{logoutLabel}</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
}

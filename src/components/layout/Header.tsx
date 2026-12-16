import { type ReactNode } from "react";
import { Sun, Moon } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { type AppView } from "../../context/AppContext";
import { useI18n } from "../../i18n";
import { useTheme } from "../../design-system/useTheme";
import { useWorkspaceChrome } from "./WorkspaceChrome";
import { workspaceViews } from "./navigation";

export const Header = ({ view = "dashboard", leading }: { view?: AppView; leading?: ReactNode }) => {
  const { isDemoMode } = useAuth();
  const { dir, t } = useI18n();
  const chrome = useWorkspaceChrome();
  const [theme, setTheme] = useTheme();
  return <header className="sp-topbar" dir={dir}>
    <div className="sp-topbar-inner">
      {leading && <div className="sp-frame-leading">{leading}</div>}
      <div className="sp-frame-title" ref={chrome?.setTitle}>
        {!chrome?.hasTitle && <div className="sp-page-heading"><h1 tabIndex={-1}>{t(workspaceViews[view].label)}</h1></div>}
      </div>
      <div className="sp-topbar-actions">
        {isDemoMode && <span role="status" className="sp-demo-badge">Demo</span>}
        <button type="button" className="icon-button" aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`} onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>{theme === "dark" ? <Sun size={19} /> : <Moon size={19} />}</button>
      </div>
    </div>
    <div className="sp-frame-toolbar" ref={chrome?.setToolbar} />
  </header>;
};

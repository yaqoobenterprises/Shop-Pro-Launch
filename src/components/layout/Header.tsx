import React from "react";
import { Sun, Moon } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useApp } from "../../context/AppContext";
import { useI18n } from "../../i18n";
import { useTheme } from "../../design-system/useTheme";
import { Wordmark } from "../common/Wordmark";

export const Header: React.FC = () => {
  const { isDemoMode } = useAuth();
  const { setCurrentView } = useApp();
  const { dir } = useI18n();
  const [theme, setTheme] = useTheme();
  return <header className="sp-topbar" dir={dir}>
    <div className="sp-topbar-inner">
      <button type="button" className="sp-topbar-brand" aria-label="Shop Pro overview" onClick={() => setCurrentView("dashboard")}><Wordmark /></button>
      <div className="sp-topbar-actions">
        {isDemoMode && <span role="status" className="sp-demo-badge">Demo</span>}
        <button type="button" className="icon-button" aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`} onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>{theme === "dark" ? <Sun size={19} /> : <Moon size={19} />}</button>
      </div>
    </div>
  </header>;
};

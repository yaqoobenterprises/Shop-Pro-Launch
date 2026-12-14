import { useEffect, useState } from "react";
import { applyTheme, getSavedTheme, getThemePreference, type AppTheme, type ThemePreference } from "../lib/theme";

/** Header, public pages and Settings share the saved appearance and its resolved theme. */
export function useTheme() {
  const [theme, setTheme] = useState<AppTheme>(() => getSavedTheme());
  const [preference, setPreference] = useState<ThemePreference>(() => getThemePreference());
  useEffect(() => {
    const update = () => {
      setTheme(document.documentElement.classList.contains("dark") ? "dark" : "light");
      const current = document.documentElement.dataset.themePreference;
      setPreference(current === "system" || current === "dark" || current === "light" ? current : getThemePreference());
    };
    const fromStorage = (event: StorageEvent) => {
      if (event.key === "yaqoob-theme" || event.key === null) applyTheme(getThemePreference());
    };
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    const onSystemChange = () => {
      if (document.documentElement.dataset.themePreference === "system" || getThemePreference() === "system") applyTheme("system");
    };
    window.addEventListener("shop-pro:theme-change", update);
    window.addEventListener("storage", fromStorage);
    media?.addEventListener?.("change", onSystemChange);
    return () => {
      window.removeEventListener("shop-pro:theme-change", update);
      window.removeEventListener("storage", fromStorage);
      media?.removeEventListener?.("change", onSystemChange);
    };
  }, []);
  return [theme, applyTheme, preference] as const;
}

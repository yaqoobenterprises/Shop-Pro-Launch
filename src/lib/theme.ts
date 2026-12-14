export type AppTheme = "light" | "dark";
export type ThemePreference = AppTheme | "system";

export function getThemePreference(): ThemePreference {
  try {
    const saved = localStorage.getItem("yaqoob-theme");
    return saved === "dark" || saved === "system" ? saved : "light";
  } catch {
    return "light";
  }
}

export function resolveTheme(preference: ThemePreference): AppTheme {
  return preference === "system"
    ? (typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light")
    : preference;
}

export function getSavedTheme(): AppTheme {
  return resolveTheme(getThemePreference());
}

export function applyTheme(preference: ThemePreference): void {
  const theme = resolveTheme(preference);
  document.documentElement.classList.toggle("dark", theme === "dark");
  document.documentElement.setAttribute("data-theme", theme);
  document.documentElement.setAttribute("data-theme-preference", preference);
  try { localStorage.setItem("yaqoob-theme", preference); } catch { /* Session appearance still works. */ }
  window.dispatchEvent(new CustomEvent("shop-pro:theme-change", { detail: theme }));
}

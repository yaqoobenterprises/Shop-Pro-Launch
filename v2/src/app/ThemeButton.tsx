import { Moon, Sun } from "lucide-react";
import { Button } from "../ui/Button";
import { useTheme } from "../lib/useTheme";
export function useThemeToggle() {
  const { theme, setTheme } = useTheme();
  const dark =
    theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  return { dark, toggle: () => setTheme(dark ? "light" : "dark") };
}
export function ThemeButton() {
  const { dark, toggle } = useThemeToggle();
  return (
    <Button variant="ghost" iconOnly aria-label={dark ? "Light theme" : "Dark theme"} onClick={toggle}>
      {dark ? <Sun /> : <Moon />}
    </Button>
  );
}

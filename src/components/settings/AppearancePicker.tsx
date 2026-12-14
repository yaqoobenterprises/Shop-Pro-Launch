import { Check, Monitor, Moon, Sun } from "lucide-react";

import type { ThemePreference as Appearance } from "../../lib/theme";

interface AppearancePickerProps {
  appearance: Appearance;
  onChange: (theme: Appearance) => void;
}

export function AppearancePicker({ appearance, onChange }: AppearancePickerProps) {
  return (
    <section className="workspace-panel settings-section">
      <h2>Appearance</h2>
      <p className="settings-note">Choose how Shop Pro looks on this device.</p>
      <div className="theme-choices">
        {(["light", "dark", "system"] as const).map(theme => (
          <button
            key={theme}
            type="button"
            className="theme-choice"
            data-theme={theme}
            aria-pressed={appearance === theme}
            onClick={() => onChange(theme)}
          >
            <span className="theme-choice__preview" aria-hidden="true">
              <i /><span><b /><em /><em /></span>
            </span>
            <span className="theme-choice__label">
              {theme === "light" ? <Sun size={17} aria-hidden="true" /> : theme === "dark" ? <Moon size={17} aria-hidden="true" /> : <Monitor size={17} aria-hidden="true" />}
              {theme === "light" ? "Light" : theme === "dark" ? "Dark" : "System"}
              {appearance === theme && <Check size={17} aria-hidden="true" />}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

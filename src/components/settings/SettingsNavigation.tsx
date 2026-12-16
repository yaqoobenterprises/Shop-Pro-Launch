import { useState } from "react";
const keywords: Record<string, string> = { profile: "name email business phone address avatar", security: "password two factor 2fa authenticator", appearance: "theme light dark system", region: "currency time zone date format", categories: "income expense archived", exports: "csv json transactions", "data-tools": "recovery restore cloud backup", import: "paper register" };
import { ArrowLeft, ChevronRight, Search, type LucideIcon } from "lucide-react";

export interface SettingsNavGroup { label: string; items: { id: string; label: string; Icon: LucideIcon }[] }
export function SettingsNavigation({ groups, active, onNavigate }: {
  groups: SettingsNavGroup[]; active: string; onNavigate: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const filtered = groups.map(group => ({ ...group, items: group.items.filter(item =>
    (group.label + " " + item.label + " " + (keywords[item.id] || "")).toLowerCase().includes(query.trim().toLowerCase())
  ) })).filter(group => group.items.length);
  return <nav aria-label="Settings sections" className="settings-nav">
    <label className="settings-nav-search"><Search size={16} aria-hidden="true" /><input aria-label="Find a setting" placeholder="Find a setting…" value={query} onChange={event => setQuery(event.target.value)} /></label>
    {filtered.map(group => <div className="settings-nav-group" key={group.label}>
      <h2 className="settings-nav-label">{group.label}</h2>
      {group.items.map(({ id, label, Icon }) => <button key={id} type="button" id={`settings-nav-${id}`} aria-current={active === id ? "page" : undefined} aria-controls={`settings-panel-${id}`} onClick={() => onNavigate(id)} className={`settings-nav-item${active === id ? " is-active" : ""}`}>
        <Icon size={17} aria-hidden="true" /><span>{label}</span><ChevronRight className="settings-nav-chevron" size={16} aria-hidden="true" />
      </button>)}
    </div>)}
    {!filtered.length && <p className="settings-note" role="status">No matching settings.</p>}
  </nav>;
}
export function SettingsMobileBack({ onBack }: { onBack: () => void }) {
  return <button type="button" className="settings-mobile-back" onClick={onBack}><ArrowLeft size={16} aria-hidden="true" />All settings</button>;
}

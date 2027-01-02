import { ChevronsUpDown } from "lucide-react";
import { Avatar } from "../../ui/Avatar";
import { Menu } from "../../ui/Menu";

/** The signed-in person, and what they can do with their account on this computer. */
export function AccountMenu({
  name,
  email,
  photo,
  dark,
  onOpenChange,
  onCloseAutoFocus,
  go,
  onTheme,
  onShortcuts,
  onSignOut,
  onRemove,
}: {
  name: string;
  email: string;
  photo?: string;
  dark: boolean;
  /** Remembers the page a menu was opened on, so that focus goes to the new page's title if the choice changed it. */
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus: (event: Event) => void;
  go: (path: string) => void;
  onTheme: () => void;
  onShortcuts: () => void;
  onSignOut: () => void;
  onRemove: () => void;
}) {
  return (
    <Menu
      onOpenChange={onOpenChange}
      onCloseAutoFocus={onCloseAutoFocus}
      trigger={
        <button type="button" className="account-button" aria-label="Account menu">
          <Avatar name={name} src={photo} size={40} />
          <span className="account-copy">
            <strong>{name}</strong>
            <span>{email}</span>
          </span>
          <ChevronsUpDown className="account-chevron" aria-hidden="true" />
        </button>
      }
      items={[
        { label: "Settings", onSelect: () => go("/settings") },
        { label: dark ? "Light theme" : "Dark theme", onSelect: onTheme },
        { label: "Keyboard shortcuts", onSelect: onShortcuts },
        {
          label: "Sign out",
          onSelect: onSignOut,
        },
        {
          label: "Remove books from this computer…",
          onSelect: onRemove,
          danger: true,
        },
      ]}
    />
  );
}

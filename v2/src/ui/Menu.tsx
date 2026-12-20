import * as Dropdown from "@radix-ui/react-dropdown-menu";
import type { ReactNode } from "react";
export function Menu({
  trigger,
  items,
  onOpenChange,
  onCloseAutoFocus,
}: {
  trigger: ReactNode;
  onOpenChange?: (open: boolean) => void;
  onCloseAutoFocus?: (event: Event) => void;
  items: {
    label: string;
    onSelect: () => void;
    disabled?: boolean;
    danger?: boolean;
  }[];
}) {
  return (
    <Dropdown.Root onOpenChange={onOpenChange}>
      <Dropdown.Trigger asChild>{trigger}</Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content className="menu-content" sideOffset={8} onCloseAutoFocus={onCloseAutoFocus}>
          {!items.length && (
            <Dropdown.Item disabled className="menu-item">
              No actions available
            </Dropdown.Item>
          )}
          {items.map((i) => (
            <Dropdown.Item
              key={i.label}
              className={`menu-item ${i.danger ? "tone-neg" : ""}`}
              disabled={i.disabled}
              onSelect={i.onSelect}
            >
              {i.label}
            </Dropdown.Item>
          ))}
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
}

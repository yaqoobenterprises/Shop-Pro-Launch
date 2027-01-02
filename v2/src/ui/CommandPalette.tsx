import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Command } from "cmdk";
import { Dialog } from "./Dialog";
import { Button } from "./Button";
export type CommandItem = {
  id: string;
  label: string;
  group: "Go to" | "Actions" | "Pages" | "People" | "Accounts" | "Items" | "Entries";
  /** A short fact shown on the right, like "Owes you Rs 1,050" or "entry 713 · +1,050". */
  meta?: string;
  /** A small picture before the label, such as the person's avatar. */
  icon?: ReactNode;
  onSelect: () => void;
};
export function CommandPalette({
  items,
  disabled,
  open: controlled,
  onOpenChange,
  onCloseAutoFocus,
  trigger,
}: {
  items: CommandItem[];
  disabled?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onCloseAutoFocus?: (event: Event) => void;
  trigger?: ReactNode;
}) {
  const [localOpen, setLocalOpen] = useState(false);
  const open = controlled ?? localOpen;
  const setOpen = useCallback(
    (value: boolean) => {
      setLocalOpen(value);
      onOpenChange?.(value);
    },
    [onOpenChange],
  );
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === "k" &&
        !disabled &&
        !(e.target instanceof Element && e.target.closest("input,textarea,select,[contenteditable]")) &&
        !document.querySelector('[role="dialog"][data-state="open"], [role="menu"][data-state="open"]')
      ) {
        e.preventDefault();
        setOpen(true);
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [disabled, setOpen]);
  return (
    <Dialog
      title="Search"
      focusField
      open={open}
      onOpenChange={setOpen}
      onCloseAutoFocus={onCloseAutoFocus}
      trigger={
        trigger ?? (
          <Button disabled={disabled}>
            Search <kbd>Ctrl K</kbd>
          </Button>
        )
      }
    >
      <Command loop className="palette">
        <Command.Input
          aria-label="Search pages, people, accounts, items and entries"
          placeholder="Search people, entries and actions"
        />
        <Command.List>
          <Command.Empty>No matches</Command.Empty>
          {(["Actions", "People", "Entries", "Go to", "Pages", "Accounts", "Items"] as const).map(group => (
            <Command.Group key={group} heading={group}>
              {items
                .filter(i => i.group === group)
                .map(i => (
                  <Command.Item
                    key={i.id}
                    onSelect={() => {
                      i.onSelect();
                      setOpen(false);
                    }}
                  >
                    {i.icon}
                    <span>{i.label}</span>
                    {i.meta && <span className="palette-meta">{i.meta}</span>}
                  </Command.Item>
                ))}
            </Command.Group>
          ))}
        </Command.List>
        <div className="palette-foot" aria-hidden="true">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> Move
          </span>
          <span>
            <kbd>Enter</kbd> Open
          </span>
          <span>
            <kbd>Esc</kbd> Close
          </span>
        </div>
      </Command>
    </Dialog>
  );
}

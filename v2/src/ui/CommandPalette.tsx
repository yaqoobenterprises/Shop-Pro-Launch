import { useEffect, useState, type ReactNode } from "react";
import { Command } from "cmdk";
import { Dialog } from "./Dialog";
import { Button } from "./Button";
export type CommandItem = {
  id: string;
  label: string;
  group: "Go to" | "Actions" | "Pages" | "People" | "Accounts" | "Items" | "Entries";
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
  const setOpen = (value: boolean) => { setLocalOpen(value); onOpenChange?.(value); };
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
  }, [disabled, onOpenChange]);
  return (
    <Dialog
      title="Search"
      focusField
      open={open}
      onOpenChange={setOpen}
      onCloseAutoFocus={onCloseAutoFocus}
      trigger={
        trigger ?? <Button disabled={disabled}>
          Search <kbd>Ctrl K</kbd>
        </Button>
      }
    >
      <Command loop>
        <Command.Input
          aria-label="Search pages, people, accounts, items and entries"
          placeholder="Pages, people, accounts or items"
        />
        <Command.List>
          <Command.Empty>No matches</Command.Empty>
          {(["Go to", "Actions", "Pages", "People", "Accounts", "Items", "Entries"] as const).map(
            (group) => (
              <Command.Group key={group} heading={group}>
                {items
                  .filter((i) => i.group === group)
                  .map((i) => (
                    <Command.Item
                      key={i.id}
                      onSelect={() => {
                        i.onSelect();
                        setOpen(false);
                      }}
                    >
                      {i.label}
                    </Command.Item>
                  ))}
              </Command.Group>
            ),
          )}
        </Command.List>
      </Command>
    </Dialog>
  );
}

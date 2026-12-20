import { useEffect, useState } from "react";
import { Command } from "cmdk";
import { Dialog } from "./Dialog";
import { Button } from "./Button";
export type CommandItem = {
  id: string;
  label: string;
  group: "Pages" | "People" | "Accounts" | "Items" | "Entries";
  onSelect: () => void;
};
export function CommandPalette({
  items,
  disabled,
}: {
  items: CommandItem[];
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === "k" &&
        !disabled
      ) {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [disabled]);
  return (
    <Dialog
      title="Search Shop Pro"
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button disabled={disabled}>
          Search <kbd>Ctrl K</kbd>
        </Button>
      }
    >
      <Command loop>
        <Command.Input
          aria-label="Search pages, people, accounts, items and entries"
          placeholder="Search Shop Pro"
        />
        <Command.List>
          <Command.Empty>No matches</Command.Empty>
          {(["Pages", "People", "Accounts", "Items", "Entries"] as const).map(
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

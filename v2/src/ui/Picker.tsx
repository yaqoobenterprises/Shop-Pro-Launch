import * as Popover from "@radix-ui/react-popover";
import { Command } from "cmdk";
import { ChevronDown } from "lucide-react";
import { useState, type ButtonHTMLAttributes } from "react";
export type PickOption = {
  value: string;
  label: string;
  meta?: string;
  disabled?: boolean;
};
export function Picker({
  options,
  value,
  onValueChange,
  label = "Choose account",
  disabled,
  id,
  className = "",
  addLabel,
  onAdd,
  ...triggerProps
}: {
  options: PickOption[];
  value?: string;
  onValueChange: (value: string) => void;
  label?: string;
  disabled?: boolean;
  id?: string;
  addLabel?: string;
  onAdd?: () => void;
} & Pick<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "aria-invalid" | "aria-describedby" | "aria-labelledby" | "className"
>) {
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          {...triggerProps}
          id={id}
          className={`pick ${className}`}
          disabled={disabled}
          aria-label={
            options.find((o) => o.value === value)
              ? `${label}: ${options.find((o) => o.value === value)?.label}`
              : label
          }
        >
          {options.find((o) => o.value === value)?.label ?? label}
          <ChevronDown />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="popover" sideOffset={8}>
          <Command loop>
            <Command.Input
              aria-label={`Search ${label.toLowerCase()}`}
              placeholder="Search"
            />
            <Command.List>
              <Command.Empty>No matches</Command.Empty>
              {options.map((o) => (
                <Command.Item
                  key={o.value}
                  value={`${o.label} ${o.meta ?? ""}`}
                  disabled={o.disabled}
                  onSelect={() => {
                    onValueChange(o.value);
                    setOpen(false);
                  }}
                >
                  {o.label}
                  <span className="meta">{o.meta}</span>
                </Command.Item>
              ))}
            </Command.List>
          </Command>
          {onAdd && <button type="button" className="button ghost" onClick={() => { setOpen(false); onAdd(); }}>{addLabel ?? "Add new"}</button>}
          <Popover.Arrow fill="var(--surface)" />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

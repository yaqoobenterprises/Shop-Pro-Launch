import * as Popover from "@radix-ui/react-popover";
import { Command } from "cmdk";
import { ChevronDown } from "lucide-react";
import { useState, type ButtonHTMLAttributes, type ReactNode } from "react";
export type PickOption = {
  value: string;
  label: string;
  meta?: string;
  disabled?: boolean;
  /** A small picture before the label (a person's avatar), in the list and on the button. */
  icon?: ReactNode;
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
  display,
  showMeta = false,
  placeholder,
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
  /** Fixed button text instead of the chosen option ("All accounts"). Kept in the accessible name. */
  display?: string;
  /** Show the chosen option's meta on the button too ("Rs 1,050 due"). */
  showMeta?: boolean;
  /** Quiet text on the button while nothing is chosen. Defaults to the label. */
  placeholder?: string;
} & Pick<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "aria-invalid" | "aria-describedby" | "aria-labelledby" | "className"
>) {
  const [open, setOpen] = useState(false),
    selected = options.find(o => o.value === value);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          {...triggerProps}
          id={id}
          className={`pick ${className}`}
          disabled={disabled}
          aria-label={display ? `${display}: ${label}` : selected ? `${label}: ${selected.label}` : label}
        >
          {display ? (
            <span className="pick-val">{display}</span>
          ) : selected ? (
            <>
              {selected.icon}
              <span className="pick-val">{selected.label}</span>
              {showMeta && selected.meta && <span className="pick-meta">{selected.meta}</span>}
            </>
          ) : (
            <span className="pick-ph">{placeholder ?? label}</span>
          )}
          <ChevronDown aria-hidden="true" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="popover picker-popover" align="start" sideOffset={4}>
          <Command loop>
            <Command.Input aria-label={`Search ${label.toLowerCase()}`} placeholder="Search" />
            <Command.List>
              <Command.Empty>No matches</Command.Empty>
              {options.map(o => (
                <Command.Item
                  key={o.value}
                  value={`${o.label} ${o.meta ?? ""}`}
                  disabled={o.disabled}
                  onSelect={() => {
                    onValueChange(o.value);
                    setOpen(false);
                  }}
                >
                  {o.icon}
                  <span className="pick-option">{o.label}</span>
                  <span className="meta">{o.meta}</span>
                </Command.Item>
              ))}
            </Command.List>
          </Command>
          {onAdd && (
            <button
              type="button"
              className="button ghost"
              onClick={() => {
                setOpen(false);
                onAdd();
              }}
            >
              {addLabel ?? "Add new"}
            </button>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

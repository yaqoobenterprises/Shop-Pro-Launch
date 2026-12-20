import * as Popover from "@radix-ui/react-popover";
import { useState } from "react";
import {
  format,
  parseISO,
  startOfMonth,
  endOfMonth,
  subMonths,
  subDays,
} from "date-fns";
import { DateInput, businessToday } from "./DateInput";
import { Button } from "./Button";
export type Period = { from: string; to: string };
export function PeriodPicker({
  value,
  onValueChange,
  fyStartMonth = 7,
  disabled,
  allDates = false,
}: {
  value: Period;
  onValueChange: (value: Period) => void;
  fyStartMonth?: number;
  disabled?: boolean;
  allDates?: boolean;
}) {
  const [open, setOpen] = useState(false),
    [custom, setCustom] = useState(false),
    [draft, setDraft] = useState(value);
  const today = businessToday(),
    d = parseISO(today),
    month = startOfMonth(d),
    fy = new Date(
      d.getFullYear() - (d.getMonth() + 1 < fyStartMonth ? 1 : 0),
      fyStartMonth - 1,
      1,
    );
  const iso = (v: Date) => format(v, "yyyy-MM-dd");
  const presets: [string, Period][] = [
    ...(allDates ? [["All dates", { from: "2000-01-01", to: "9999-12-31" }] as [string, Period]] : []),
    ["Today", { from: today, to: today }],
    ["This month", { from: iso(month), to: today }],
    [
      "Last month",
      {
        from: iso(subMonths(month, 1)),
        to: iso(endOfMonth(subMonths(month, 1))),
      },
    ],
    ["This FY", { from: iso(fy), to: today }],
    ["Last FY", { from: iso(subMonths(fy, 12)), to: iso(subDays(fy, 1)) }],
  ];
  return (
    <Popover.Root
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        setCustom(false);
        setDraft(value);
      }}
    >
      <Popover.Trigger asChild>
        <Button disabled={disabled}>
          {presets.find(
            ([, p]) => p.from === value.from && p.to === value.to,
          )?.[0] ??
            `${format(parseISO(value.from), "dd MMM yyyy")} – ${format(parseISO(value.to), "dd MMM yyyy")}`}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="popover stack" sideOffset={8}>
          {presets.map(([label, p]) => (
            <Button
              key={label}
              variant="ghost"
              onClick={() => {
                onValueChange(p);
                setOpen(false);
              }}
            >
              {label}
            </Button>
          ))}
          <Button onClick={() => setCustom(true)}>Custom</Button>
          {custom && (
            <>
              <DateInput
                label="From"
                value={draft.from}
                onValueChange={(from) => setDraft({ ...draft, from })}
              />
              <DateInput
                label="To"
                value={draft.to}
                min={draft.from}
                onValueChange={(to) => setDraft({ ...draft, to })}
              />
              <Button
                disabled={draft.from > draft.to}
                onClick={() => {
                  onValueChange(draft);
                  setOpen(false);
                }}
              >
                Apply period
              </Button>
            </>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

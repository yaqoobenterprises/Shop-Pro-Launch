import * as Popover from "@radix-ui/react-popover";
import { useState, type ButtonHTMLAttributes } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import {
  addDays,
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  format,
  getISODay,
  parseISO,
  startOfMonth,
} from "date-fns";
import { TZDate } from "@date-fns/tz";
import { Button } from "./Button";
export const businessToday = () =>
  format(TZDate.tz("Asia/Karachi"), "yyyy-MM-dd");
export function DateInput({
  value,
  onValueChange,
  label = "Date",
  disabled,
  id,
  min = "2000-01-01",
  max = businessToday(),
  className = "",
  ...triggerProps
}: {
  value: string;
  onValueChange: (date: string) => void;
  label?: string;
  disabled?: boolean;
  id?: string;
  min?: string;
  max?: string;
} & Pick<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "aria-invalid" | "aria-describedby" | "aria-labelledby" | "className"
>) {
  const [open, setOpen] = useState(false),
    [month, setMonth] = useState(startOfMonth(parseISO(value || max)));
  const choose = (date: string) => {
    onValueChange(date);
    setOpen(false);
  };
  const days = eachDayOfInterval({ start: month, end: endOfMonth(month) });
  return (
    <Popover.Root
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (v) setMonth(startOfMonth(parseISO(value || max)));
      }}
    >
      <Popover.Trigger asChild>
        <button
          type="button"
          {...triggerProps}
          id={id}
          className={`pick number ${className}`}
          aria-label={`${label}: ${value ? format(parseISO(value), "dd MMM yyyy") : "Choose date"}`}
          disabled={disabled}
        >
          {value ? format(parseISO(value), "dd MMM yyyy") : "Choose date"}
          <CalendarDays />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="popover calendar"
          sideOffset={8}
          aria-label="Calendar"
        >
          <div className="row spread">
            <Button
              iconOnly
              aria-label="Previous month"
              disabled={format(month, "yyyy-MM") <= min.slice(0, 7)}
              onClick={() => setMonth(addMonths(month, -1))}
            >
              <ChevronLeft />
            </Button>
            <span>{format(month, "MMMM yyyy")}</span>
            <Button
              iconOnly
              aria-label="Next month"
              disabled={format(month, "yyyy-MM") >= max.slice(0, 7)}
              onClick={() => setMonth(addMonths(month, 1))}
            >
              <ChevronRight />
            </Button>
          </div>
          <div className="calendar-grid">
            {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => (
              <span key={d} className="meta">
                {d}
              </span>
            ))}
            {Array.from({ length: getISODay(month) - 1 }, (_, i) => (
              <span key={`blank${i}`} />
            ))}
            {days.map((d) => {
              const key = format(d, "yyyy-MM-dd");
              return (
                <button
                  key={key}
                  aria-label={format(d, "dd MMM yyyy")}
                  aria-pressed={key === value}
                  disabled={key < min || key > max}
                  onClick={() => choose(key)}
                  onKeyDown={(e) => {
                    const offset = {
                      ArrowRight: 1,
                      ArrowLeft: -1,
                      ArrowDown: 7,
                      ArrowUp: -7,
                    }[e.key];
                    if (offset) {
                      e.preventDefault();
                      const target = format(addDays(d, offset), "dd MMM yyyy");
                      e.currentTarget.parentElement
                        ?.querySelector<HTMLButtonElement>(
                          `button[aria-label="${target}"]`,
                        )
                        ?.focus();
                    }
                  }}
                >
                  {format(d, "d")}
                </button>
              );
            })}
          </div>
          <Button
            variant="ghost"
            disabled={businessToday() < min || businessToday() > max}
            onClick={() => choose(businessToday())}
          >
            Today
          </Button>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

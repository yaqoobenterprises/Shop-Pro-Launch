import * as Popover from "@radix-ui/react-popover";
import { useState, type ButtonHTMLAttributes } from "react";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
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
export const businessToday = () => format(TZDate.tz("Asia/Karachi"), "yyyy-MM-dd");
export function DateInput({
  value,
  onValueChange,
  label = "Date",
  disabled,
  id,
  min = "2000-01-01",
  max = businessToday(),
  className = "",
  friendly = false,
  ...triggerProps
}: {
  value: string;
  onValueChange: (date: string) => void;
  label?: string;
  disabled?: boolean;
  id?: string;
  min?: string;
  max?: string;
  /** "Today, 22 Dec" with the calendar icon first, and Today / Yesterday one click away. */
  friendly?: boolean;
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
      onOpenChange={v => {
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
          {friendly ? (
            <>
              <CalendarDays aria-hidden="true" />
              <span className="pick-val">{value ? friendlyDate(value) : "Choose date"}</span>
              <ChevronDown aria-hidden="true" />
            </>
          ) : (
            <>
              {value ? format(parseISO(value), "dd MMM yyyy") : "Choose date"}
              <CalendarDays />
            </>
          )}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="popover calendar" sideOffset={8} aria-label="Calendar">
          {friendly && (
            <div className="calendar-quick">
              {[
                ["Today", 0],
                ["Yesterday", -1],
              ].map(([name, offset]) => {
                const day = format(addDays(parseISO(businessToday()), Number(offset)), "yyyy-MM-dd");
                return (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={day === value}
                    disabled={day < min || day > max}
                    onClick={() => choose(day)}
                  >
                    {name}
                  </button>
                );
              })}
            </div>
          )}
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
            {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map(d => (
              <span key={d} className="meta">
                {d}
              </span>
            ))}
            {Array.from({ length: getISODay(month) - 1 }, (_, i) => (
              <span key={`blank${i}`} />
            ))}
            {days.map(d => {
              const key = format(d, "yyyy-MM-dd");
              return (
                <button
                  key={key}
                  aria-label={format(d, "dd MMM yyyy")}
                  aria-pressed={key === value}
                  disabled={key < min || key > max}
                  onClick={() => choose(key)}
                  onKeyDown={e => {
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
                        ?.querySelector<HTMLButtonElement>(`button[aria-label="${target}"]`)
                        ?.focus();
                    }
                  }}
                >
                  {format(d, "d")}
                </button>
              );
            })}
          </div>
          {!friendly && (
            <Button
              variant="ghost"
              disabled={businessToday() < min || businessToday() > max}
              onClick={() => choose(businessToday())}
            >
              Today
            </Button>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** "Today, 22 Dec", "Yesterday, 21 Dec", "Mon, 14 Dec", and the year only when it is not this year. */
export function friendlyDate(value: string) {
  const today = businessToday(),
    d = parseISO(value);
  if (value === today) return `Today, ${format(d, "d MMM")}`;
  if (value === format(addDays(parseISO(today), -1), "yyyy-MM-dd")) return `Yesterday, ${format(d, "d MMM")}`;
  return format(d, value.slice(0, 4) === today.slice(0, 4) ? "EEE, d MMM" : "EEE, d MMM yyyy");
}

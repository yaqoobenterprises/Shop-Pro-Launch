import { formatMoney, parseAmount } from "../../lib/money";
import { money } from "./shared";

/** The amount: "Rs", the figure, and while a sum like 500+250 or 3x150 is typed, its result. */
export function AmountBox({
  value,
  onChange,
  autoFocus,
  ...aria
}: {
  value: string;
  onChange: (v: string) => void;
  autoFocus?: boolean;
  id?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}) {
  const parsed = parseAmount(value),
    sum = /[+*/x×]|\d\s*-/i.test(value) && parsed.ok;
  return (
    <div className="amt">
      <span className="pre" aria-hidden="true">
        Rs
      </span>
      <input
        {...aria}
        className="number"
        inputMode="decimal"
        autoComplete="off"
        placeholder="0"
        autoFocus={autoFocus}
        value={value}
        onChange={e => onChange(e.target.value)}
        onBlur={() => {
          if (parsed.ok) onChange(formatMoney(parsed.paisa));
        }}
      />
      <span className={`calc number${sum ? " on" : ""}`} aria-live="polite">
        {sum && parsed.ok ? `= ${money(parsed.paisa)}` : ""}
      </span>
    </div>
  );
}

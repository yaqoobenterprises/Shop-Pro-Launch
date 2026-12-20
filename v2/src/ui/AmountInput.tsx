import { useEffect, useId, useState, type InputHTMLAttributes } from "react";
import { formatMoney, parseAmount } from "../lib/money";
export function AmountInput({
  value,
  onValueChange,
  optional = false,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & {
  value?: number;
  optional?: boolean;
  onValueChange: (paisa: number) => void;
}) {
  const generated = useId(),
    id = props.id ?? generated;
  const [text, setText] = useState(value ? formatMoney(value) : ""),
    [error, setError] = useState(false);
  useEffect(() => {
    setText(value ? formatMoney(value) : "");
  }, [value]);
  return (
    <div className="field">
      <div
        className="amount-wrap"
        role="group"
        aria-disabled={props.disabled || undefined}
      >
        <span className="amount-prefix" aria-hidden="true">
          Rs
        </span>
        <input
          {...props}
          id={id}
          className={`input amount-input number ${props.className ?? ""}`}
          inputMode="decimal"
          value={text}
          aria-invalid={error || props["aria-invalid"]}
          aria-describedby={
            error && !props["aria-invalid"]
              ? `${id}-parse-error`
              : props["aria-describedby"]
          }
          onChange={(e) => {
            setText(e.target.value);
            setError(false);
          }}
          onBlur={(e) => {
            if (optional && !text.trim()) {
              setError(false); onValueChange(0); props.onBlur?.(e); return;
            }
            const result = parseAmount(text);
            setError(!result.ok);
            if (result.ok) {
              setText(formatMoney(result.paisa));
              onValueChange(result.paisa);
            }
            props.onBlur?.(e);
          }}
        />
      </div>
      {error && !props["aria-invalid"] && (
        <span id={`${id}-parse-error`} className="error" role="alert">
          Enter an amount
        </span>
      )}
    </div>
  );
}

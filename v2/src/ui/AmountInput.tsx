import { useEffect, useId, useState, type InputHTMLAttributes } from "react";
import { formatMoney, parseAmount } from "../lib/money";
export function AmountInput({
  value,
  onValueChange,
  optional = false,
  textValue,
  onTextChange,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & {
  value?: number;
  optional?: boolean;
  textValue?: string;
  onTextChange?: (text: string) => void;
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
          placeholder="0"
          {...props}
          id={id}
          className={`input amount-input number ${props.className ?? ""}`}
          inputMode="decimal"
          value={textValue ?? text}
          aria-invalid={error || props["aria-invalid"]}
          aria-describedby={
            error && !props["aria-invalid"]
              ? `${id}-parse-error`
              : props["aria-describedby"]
          }
          onChange={(e) => {
            setText(e.target.value);
            onTextChange?.(e.target.value);
            setError(false);
          }}
          onBlur={(e) => {
            const current = textValue ?? text;
            if (!current.trim()) {
              // Leaving an empty amount is not a mistake yet; the form says "Enter an amount" only on Post.
              setError(false); if (optional) onValueChange(0); props.onBlur?.(e); return;
            }
            const result = parseAmount(current);
            setError(!result.ok);
            if (result.ok) {
              setText(formatMoney(result.paisa));
              onTextChange?.(formatMoney(result.paisa));
              onValueChange(result.paisa);
            }
            props.onBlur?.(e);
          }}
        />
      </div>
      {onTextChange && /[+*/x×]|\d\s*-/i.test(textValue ?? text) && parseAmount(textValue ?? text).ok && (
        <span className="meta expression-result">= {formatMoney((parseAmount(textValue ?? text) as { ok: true; paisa: number }).paisa)}</span>
      )}
      {error && !props["aria-invalid"] && (
        <span id={`${id}-parse-error`} className="error" role="alert">
          Enter an amount
        </span>
      )}
    </div>
  );
}

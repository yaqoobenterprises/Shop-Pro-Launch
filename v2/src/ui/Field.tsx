import {
  cloneElement,
  useId,
  type ReactElement,
  type InputHTMLAttributes,
} from "react";
export function Field({
  label,
  error,
  hint,
  children,
}: {
  label: string;
  error?: string;
  /** One short helper line under the field; replaced by the error when there is one. */
  hint?: string;
  children: ReactElement<InputHTMLAttributes<HTMLInputElement>>;
}) {
  const id = useId();
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      {cloneElement(children, {
        id,
        "aria-invalid": error
          ? true
          : (children.props["aria-invalid"] ?? false),
        "aria-describedby": error ? `${id}-error` : hint ? `${id}-hint` : undefined,
      })}
      {hint && !error && (
        <span id={`${id}-hint`} className="field-hint">
          {hint}
        </span>
      )}
      {error && (
        <span id={`${id}-error`} className="error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

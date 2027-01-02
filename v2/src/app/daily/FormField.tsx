import { cloneElement, useId, type ReactElement, type ReactNode } from "react";

/** One field: its label on the left of the label row, a short hint or the error on the right,
 *  so an error never pushes the form down. */
export function FormField({
  label,
  side,
  error,
  full,
  optional,
  group,
  children,
}: {
  label: string;
  side?: ReactNode;
  error?: string;
  full?: boolean;
  optional?: boolean;
  group?: boolean;
  children: ReactElement<Record<string, unknown>>;
}) {
  const id = useId(),
    cid = `${id}c`,
    eid = `${id}e`;
  return (
    <div className={`f${full ? " full" : ""}${error ? " err" : ""}`}>
      <div className="f-head">
        <span className="f-lbl">
          <label id={`${id}l`} htmlFor={group ? undefined : cid}>
            {label}
          </label>
          {optional && <em> optional</em>}
        </span>
        {error ? (
          <span className="f-err" id={eid} role="alert">
            {error}
          </span>
        ) : side ? (
          <span className="f-side">{side}</span>
        ) : null}
      </div>
      {cloneElement(children, {
        id: cid,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": error ? eid : undefined,
        ...(group ? { "aria-labelledby": `${id}l` } : {}),
      })}
    </div>
  );
}

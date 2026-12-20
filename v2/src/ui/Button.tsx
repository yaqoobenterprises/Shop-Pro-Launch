import type { ButtonHTMLAttributes, ReactNode } from "react";
type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  children: ReactNode;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "md" | "sm";
  loading?: boolean;
} & ({ iconOnly: true; "aria-label": string } | { iconOnly?: false });
export function Button({
  children,
  variant = "secondary",
  size = "md",
  loading,
  iconOnly,
  className = "",
  disabled,
  ...props
}: Props) {
  return (
    <button
      type="button"
      {...props}
      aria-label={
        props["aria-label"] ??
        (loading && typeof children === "string" ? children : undefined)
      }
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`button ${variant} ${size} ${iconOnly ? "icon-only" : ""} ${loading ? "button-loading" : ""} ${className}`}
    >
      <span className="button-label row">{children}</span>
      {loading && <span className="spinner" aria-hidden="true" />}
    </button>
  );
}

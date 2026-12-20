import type { ReactNode } from "react";
export function Card({
  title,
  action,
  children,
  className = "",
}: {
  title?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`card ${className}`}>
      {title && (
        <header className="card-header">
          <h3>{title}</h3>
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

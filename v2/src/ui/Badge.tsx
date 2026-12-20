import type { ReactNode } from "react";
export function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "pos" | "neg" | "warn";
}) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

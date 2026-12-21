import type { ReactNode } from "react";
/** An empty state says what is missing and, where it helps, the next step. No stock icon: the same inbox
 *  picture on every card is noise, and the words already say it. */
export function Empty({
  title = "No entries yet",
  action,
}: {
  title?: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <span>{title}</span>
      {action}
    </div>
  );
}

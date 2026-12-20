import { Inbox } from "lucide-react";
import type { ReactNode } from "react";
export function Empty({
  title = "No entries yet",
  action,
}: {
  title?: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <Inbox aria-hidden="true" />
      <span>{title}</span>
      {action}
    </div>
  );
}

import { useSyncExternalStore } from "react";
let nextId = 0;
type Notice = {
  id: number;
  message: string;
  action?: { label: string; onClick: () => void };
};
let notices: Notice[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());
const dismiss = (id: number) => {
  notices = notices.filter((n) => n.id !== id);
  emit();
};
export function toast(message: string, action?: Notice["action"], options: { persist?: boolean } = {}) {
  const id = ++nextId;
  notices = [...notices, { id, message, ...(action ? { action } : {}) }];
  emit();
  // A persistent notice (like "new version ready") stays until its action or the next reload.
  if (!options.persist) setTimeout(() => dismiss(id), 5000);
  return () => dismiss(id);
}
const empty: Notice[] = [];
export function Toast() {
  const items = useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    () => notices,
    () => empty,
  );
  return (
    <div
      className="toast-host"
      role="region"
      aria-live="polite"
      aria-label="Notifications"
    >
      {items.map((n) => (
        <div className="toast" key={n.id} role="status">
          <span>{n.message}</span>
          {n.action && (
            <button
              onClick={() => {
                dismiss(n.id);
                n.action?.onClick();
              }}
            >
              {n.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

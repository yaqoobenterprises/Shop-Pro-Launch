import * as Popover from "@radix-ui/react-popover";
import { useEffect, useState } from "react";
import { useBook, useRejected, useSync, useWorkspace } from "../data/hooks";
import { aside } from "../data/outbox";
import type { SyncStatus } from "../data/status";
import { Button } from "../ui/Button";
import { formatMoney } from "../lib/money";
import { displayDate } from "../engine/validation";
import { changeTitle, isEntryDraft } from "./daily/change";
export function syncLabel(status: SyncStatus) {
  if (status.rejected) return `${status.rejected} not saved`;
  if (status.state === "offline") return `Offline · ${status.pending} pending`;
  if (status.state === "waiting") return status.pending ? `${status.pending} waiting to sync` : "Connecting…";
  return status.state === "syncing" ? "Syncing…" : "Synced";
}
const syncedAt = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});
/** A save that takes longer than this is being worked out, not just sent. */
const LONG = 3000;
function useLongSave(op_id: string | undefined) {
  const [long, setLong] = useState<string>();
  useEffect(() => {
    if (!op_id) return;
    const timer = setTimeout(() => setLong(op_id), LONG);
    return () => clearTimeout(timer);
  }, [op_id]);
  return !!op_id && long === op_id;
}
/** Work that is only on this device: how much, when it last synced, and a way to try now. */
function WaitingDetails({ label, offline, pending }: { label: string; offline: boolean; pending: number }) {
  const { store, sync } = useWorkspace(),
    [busy, setBusy] = useState(false),
    at = store?.getSnapshot().meta.synced_at;
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button type="button" className="sync-review calm">
          {label}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="rejected-popover"
          side="right"
          align="start"
          sideOffset={8}
          role="dialog"
          aria-label="Waiting to sync"
        >
          <h2>{pending ? "Saved on this device" : "Not connected yet"}</h2>
          <p>
            {pending
              ? `${pending} ${pending === 1 ? "change is" : "changes are"} waiting to reach the server. Other devices can't see ${pending === 1 ? "it" : "them"} yet.`
              : "Nothing is waiting on this device."}
          </p>
          {at && <p className="meta">Last synced {syncedAt.format(Date.parse(at))}</p>}
          <div className="row">
            {!offline && (
              <Button
                size="sm"
                loading={busy}
                onClick={() => {
                  setBusy(true);
                  void sync
                    ?.retryNow()
                    .catch(() => {})
                    .finally(() => setBusy(false));
                }}
              >
                Sync now
              </Button>
            )}
            <Popover.Close asChild>
              <Button size="sm" variant="ghost">
                Close
              </Button>
            </Popover.Close>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
export function SyncIndicator({ onReview }: { onReview?: (opId: string) => void }) {
  const status = useSync(),
    rejected = useRejected(),
    book = useBook(b => b);
  // Set aside by the server's own trouble: it counts here and the app keeps trying, so it is not a refusal.
  const trying = rejected.length > 0 && rejected.every(aside),
    long = useLongSave(status.reworking),
    label = trying
      ? `${syncLabel(status)} yet`
      : long && !status.rejected
        ? "Working out later entries…"
        : syncLabel(status);
  return (
    <div
      className={`sync-indicator ${status.rejected && !trying ? "tone-neg" : status.rejected ? "tone-warn" : status.state === "offline" ? "tone-warn" : ""}`}
      aria-live="polite"
    >
      {status.rejected ? (
        <Popover.Root>
          <Popover.Trigger asChild>
            <button type="button" className="sync-review">
              {label}
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              className="rejected-popover"
              side="right"
              align="start"
              sideOffset={8}
              role="dialog"
              aria-label={trying ? "Not saved yet" : "Not saved"}
            >
              <h2>{trying ? "Not saved yet" : "Not saved"}</h2>
              <ul>
                {rejected.map(item => {
                  const p = item.args.p as
                    { id?: string; kind?: string; date?: string; input?: { amount?: number } } | undefined;
                  const entry = book?.entries.get(String(p?.id ?? item.args.p_id));
                  const title = book ? changeTitle(book, item) : item.fn.replaceAll("_", " ");
                  const date = p?.date ?? entry?.date;
                  const amount = isEntryDraft(item) ? (p?.input?.amount ?? entry?.amount) : undefined;
                  return (
                    <li key={item.op_id}>
                      <div className="rejected-meta">
                        <span>
                          {title}
                          {date ? ` · ${displayDate(date)}` : ""}
                        </span>
                        {amount !== undefined && (
                          <span className="number">{formatMoney(amount, { rs: true })}</span>
                        )}
                      </div>
                      <p>{item.error?.message}</p>
                      {onReview && (
                        <Button size="sm" variant="ghost" onClick={() => onReview(item.op_id)}>
                          Review
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
              <Popover.Close asChild>
                <Button size="sm">Close</Button>
              </Popover.Close>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      ) : status.state === "waiting" || (status.state === "offline" && status.pending) ? (
        <WaitingDetails label={label} offline={status.state === "offline"} pending={status.pending} />
      ) : (
        <span>{label}</span>
      )}
    </div>
  );
}

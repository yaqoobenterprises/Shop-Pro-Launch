import * as Popover from "@radix-ui/react-popover";
import { useBook, useRejected, useSync } from "../data/hooks";
import type { SyncStatus } from "../data/status";
import { Button } from "../ui/Button";
import { formatMoney } from "../lib/money";
export function syncLabel(status: SyncStatus) {
  if (status.rejected) return `${status.rejected} not saved`;
  if (status.state === "offline") return `Offline · ${status.pending} pending`;
  return status.state === "syncing" ? "Syncing…" : "Synced";
}
export function SyncIndicator({ onReview }: { onReview?: (opId: string) => void }) {
  const status = useSync(), rejected = useRejected(), book = useBook(b => b);
  const label = syncLabel(status);
  return <div className={`sync-indicator ${status.rejected ? "tone-neg" : status.state === "offline" ? "tone-warn" : ""}`} aria-live="polite">
    {status.rejected ? <Popover.Root><Popover.Trigger asChild><button type="button" className="sync-review">{label}</button></Popover.Trigger><Popover.Portal><Popover.Content className="rejected-popover" side="right" align="start" sideOffset={8} role="dialog" aria-label="Entries not saved">
      <h2>Entries not saved</h2><ul>{rejected.map(item => {
        const p = item.args.p as { id?: string; kind?: string; date?: string; input?: { amount?: number } } | undefined;
        const entry = book?.entries.get(String(p?.id ?? item.args.p_id));
        const kind = p?.kind ?? entry?.kind ?? item.fn.replaceAll("_", " ");
        const date = p?.date ?? entry?.date;
        const amount = p?.input?.amount ?? entry?.amount;
        return <li key={item.op_id}><div className="rejected-meta"><span>{kind.replaceAll("_", " ")}{date ? ` · ${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Karachi" }).format(new Date(`${date}T12:00:00Z`))}` : ""}</span>{amount !== undefined && <span className="number">{formatMoney(amount, { rs: true })}</span>}</div><p>{item.error?.message}</p>{onReview && <Button size="sm" variant="ghost" onClick={() => onReview(item.op_id)}>Review</Button>}</li>;
      })}</ul><Popover.Close asChild><Button size="sm">Close</Button></Popover.Close>
    </Popover.Content></Popover.Portal></Popover.Root> : <span>{label}</span>}
  </div>;
}

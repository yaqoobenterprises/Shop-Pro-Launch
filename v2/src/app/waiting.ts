import type { OutboxItem } from "../data/types";
/** Short internet cuts are normal. After two hours the owner should know the work is on this device only. */
export const WAIT_LIMIT = 2 * 3600_000;
export type Waiting = { count: number; since: string };
/** Work still to be sent, if the oldest of it has waited past the limit. Refused entries have their own notice. */
export function oldestWaiting(outbox: OutboxItem[], now: number): Waiting | null {
  const items = outbox.filter(i => i.status !== "rejected");
  if (!items.length) return null;
  const since = items.reduce(
    (a, i) => (Date.parse(i.created_at) < Date.parse(a) ? i.created_at : a),
    items[0]!.created_at,
  );
  return now - Date.parse(since) >= WAIT_LIMIT ? { count: items.length, since } : null;
}
const zone = { timeZone: "Asia/Karachi" } as const;
const day = new Intl.DateTimeFormat("en-GB", { ...zone, day: "numeric", month: "short" });
const clock = new Intl.DateTimeFormat("en-US", { ...zone, hour: "numeric", minute: "2-digit" });
export function waitingMessage({ count, since }: Waiting, now: number): string {
  const at = Date.parse(since),
    time = clock.format(at).replace(/\s?([AP])M$/, (_, m: string) => ` ${m.toLowerCase()}m`);
  return `${count} ${count === 1 ? "change is" : "changes are"} only on this device since ${day.format(at) === day.format(now) ? "" : `${day.format(at)}, `}${time}. Connect to the internet, and don't clear this browser's data until they sync.`;
}

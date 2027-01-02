import { refs, object } from "../engine/validation";
import type { LocalState, OutboxItem } from "./types";
export function ordered(items: OutboxItem[]): OutboxItem[] {
  return [...items].sort(
    (a, b) => a.created_at.localeCompare(b.created_at) || a.op_id.localeCompare(b.op_id),
  );
}
export function target(item: OutboxItem): string | undefined {
  const p = object(item.args.p);
  return typeof p.id === "string" ? p.id : typeof item.args.p_id === "string" ? item.args.p_id : undefined;
}
/** Set aside because the server could not finish it. The books never refused it, so it still counts on this device,
 *  marked as not saved yet, and the app keeps trying it behind other work. */
export const aside = (item: OutboxItem) => item.error?.code === "server";
/** Refused for a reason the person has to look at. It does not count in the books. */
export const refused = (item: OutboxItem) => item.status === "rejected" && !aside(item);
/** Listed under "not saved". */
export const inReview = (item: OutboxItem) => item.status === "rejected" || aside(item);
const masters: Partial<Record<OutboxItem["fn"], "people" | "accounts" | "items" | "bills">> = {
  save_person: "people",
  save_account: "accounts",
  save_item: "items",
  save_bill: "bills",
};
const entryChanges = new Set<string>(["update_entry", "delete_entry", "restore_entry"]);
/** Every record a request needs to exist before it can be saved. */
function needs(item: OutboxItem): string[] {
  const of = (key: string, table: string) => refs(item.args, key).map(id => `${table}:${id}`);
  return [
    ...of("person_id", "people"),
    ...of("item_id", "items"),
    ...of("bill_id", "bills"),
    ...of("sale_id", "entries"),
    // Also money, income, expense, from and to accounts: refs matches by suffix.
    ...of("account_id", "accounts"),
  ];
}
export type KnownRows = Partial<Pick<LocalState, "people" | "accounts" | "items" | "bills">>;
/** Queued work that cannot go out until the work it needs has. By default everything under "not saved" holds back what
 *  needs it. With `stops = refused` the answer is what the books leave out: work set aside still counts. Only real dependencies wait: a record
 *  whose creation was refused, and later changes to an entry whose own change was refused. One refused
 *  entry never holds back another entry of the same customer: the server checks each on its own. */
export function heldItems(items: OutboxItem[], known: KnownRows = {}, stops = inReview): Set<string> {
  const missing = new Set<string>(),
    stuck = new Set<string>(),
    held = new Set<string>();
  for (const item of ordered(items)) {
    const id = target(item),
      table = masters[item.fn];
    const waits =
      needs(item).some(key => missing.has(key)) ||
      (!!id && (entryChanges.has(item.fn) ? stuck.has(id) : !!table && missing.has(`${table}:${id}`)));
    if (!stops(item) && !waits) continue;
    if (!stops(item)) held.add(item.op_id);
    if (!id) continue;
    if (table) {
      // Refusing a change to a saved person or item leaves that record as it was; only a refused new one is missing.
      if (!(known[table] ?? []).some(row => row.id === id)) missing.add(`${table}:${id}`);
    } else {
      stuck.add(id);
      if (item.fn === "post_entry") missing.add(`entries:${id}`);
    }
  }
  return held;
}
export function nextCreatedAt(items: OutboxItem[], now = Date.now()): string {
  return new Date(Math.max(now, ...items.map(i => Date.parse(i.created_at) + 1))).toISOString();
}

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
const closings = new Set<string>(["close_books", "reopen_books"]);
/** Set aside because the server could not finish it. The books never refused it, so it still counts on this device,
 *  marked as not saved yet, and the app keeps trying it behind other work. Closing and reopening the books are not
 *  tried again by themselves: done later, they would undo what the person has closed or reopened since. */
export const aside = (item: OutboxItem) => item.error?.code === "server" && !closings.has(item.fn);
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
/** The people, items and entries a change is about. Not the accounts: nearly every entry shares the cash account. */
function subjects(state: LocalState, item: OutboxItem): Set<string> {
  const id = target(item),
    row = state.entries.find(r => r.id === id),
    of = (value: unknown) => ["person_id", "item_id", "sale_id"].flatMap(key => refs(value, key));
  return new Set([...(id ? [id] : []), ...of([item.args, row?.server?.input, row?.pending?.input])]);
}
/** The earlier work, set aside or waiting for it, that can be the reason the books refused this one: it is about the
 *  same item, person or entry, or it gives up the name this one takes. Without it the server has less stock, for
 *  example, than this device counted when the person saved. Only earlier work, so two can never wait for each other. */
export function blockedBy(state: LocalState, item: OutboxItem, code: string): OutboxItem | undefined {
  const table = masters[item.fn],
    name = (value: unknown) => (typeof value === "string" ? value.trim().toLowerCase() : undefined),
    wanted = name(object(item.args.p).name),
    gone = heldItems(state.outbox, state, refused),
    queue = ordered(state.outbox);
  return queue
    .slice(0, queue.indexOf(item))
    .filter(i => !refused(i) && !gone.has(i.op_id))
    .find(i => {
      if (code !== "name_taken") return about(state, item, i);
      const p = object(i.args.p);
      return (
        !!table &&
        i.fn === item.fn &&
        name(state[table].find(r => r.id === target(i))?.name) === wanted &&
        ((p.name !== undefined && name(p.name) !== wanted) || p.archived === true)
      );
    });
}
/** Newer work that was set aside too, and may be what this one lacks: the server can answer them in either order. */
export function mayFollow(state: LocalState, item: OutboxItem): boolean {
  const queue = ordered(state.outbox);
  return queue.slice(queue.indexOf(item) + 1).some(i => aside(i) && about(state, item, i));
}
/** Whether `other` is about something this one needs or is about. */
function about(state: LocalState, item: OutboxItem, other: OutboxItem): boolean {
  const mine = subjects(state, item);
  return (
    needs(item).some(key => key.endsWith(`:${target(other)}`)) ||
    [...subjects(state, other)].some(id => mine.has(id))
  );
}
export type KnownRows = Partial<Pick<LocalState, "people" | "accounts" | "items" | "bills">>;
/** Queued work that cannot go out until the work it needs has. By default everything under "not saved" holds back what
 *  needs it. With `stops = refused` the answer is what the books leave out: work set aside still counts.
 *  Only real dependencies wait: a record whose creation was refused, later changes to an entry whose own change was
 *  refused, later changes to a record whose change is set aside (the older one must not come last), and work the books
 *  refused for want of something set aside. One refused entry never holds back another entry of the same customer:
 *  the server checks each on its own. */
export function heldItems(items: OutboxItem[], known: KnownRows = {}, stops = inReview): Set<string> {
  const missing = new Set<string>(),
    stuck = new Set<string>(),
    held = new Set<string>(),
    first = new Set<string>(),
    sends = stops === inReview,
    // What is not counted either, because it needs something that was really refused: no reason to wait for it.
    gone = sends ? heldItems(items, known, refused) : held,
    at = new Map(items.map(i => [i.op_id, i]));
  for (const item of ordered(items)) {
    const id = target(item),
      table = masters[item.fn],
      record = table || ["save_organization", "save_profile"].includes(item.fn) ? `${item.fn}:${id}` : "",
      before = item.waits_for ? at.get(item.waits_for) : undefined;
    const waits =
      (sends &&
        ((!!record && first.has(record)) || (!!before && !refused(before) && !gone.has(before.op_id)))) ||
      needs(item).some(key => missing.has(key)) ||
      (!!id && (entryChanges.has(item.fn) ? stuck.has(id) : !!table && missing.has(`${table}:${id}`)));
    if (!stops(item) && !waits) continue;
    if (!stops(item)) held.add(item.op_id);
    if (sends && record && !refused(item)) first.add(record);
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

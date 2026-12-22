import { refs, object } from "../engine/validation";
import type { OutboxItem } from "./types";
export function ordered(items: OutboxItem[]): OutboxItem[] {
  return [...items].sort(
    (a, b) =>
      a.created_at.localeCompare(b.created_at) ||
      a.op_id.localeCompare(b.op_id),
  );
}
export function target(item: OutboxItem): string | undefined {
  const p = object(item.args.p);
  return typeof p.id === "string"
    ? p.id
    : typeof item.args.p_id === "string"
      ? item.args.p_id
      : undefined;
}
function affected(item: OutboxItem): string[] {
  const id = target(item),
    prefix =
      item.fn === "save_person"
        ? "person"
        : item.fn === "save_account"
          ? "account"
          : item.fn === "save_item"
            ? "item"
            : item.fn === "save_bill"
              ? "bill"
              : "entry";
  return [
    ...(id ? [`${prefix}:${id}`] : []),
    ...refs(object(item.args.p).input, "person_id").map((id) => `person:${id}`),
  ];
}
function references(item: OutboxItem): string[] {
  return [
    ...affected(item),
    ...refs(item.args, "person_id").map((id) => `person:${id}`),
    ...refs(item.args, "item_id").map((id) => `item:${id}`),
    ...refs(item.args, "account_id").map((id) => `account:${id}`),
  ];
}
export function heldItems(items: OutboxItem[]): Set<string> {
  const blocked = new Set<string>(),
    held = new Set<string>();
  for (const item of ordered(items)) {
    if (item.status === "rejected")
      for (const key of affected(item)) blocked.add(key);
    else if (references(item).some((key) => blocked.has(key))) {
      held.add(item.op_id);
      for (const key of affected(item)) blocked.add(key);
    }
  }
  return held;
}
export function nextCreatedAt(items: OutboxItem[], now = Date.now()): string {
  return new Date(
    Math.max(now, ...items.map((i) => Date.parse(i.created_at) + 1)),
  ).toISOString();
}

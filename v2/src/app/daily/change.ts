import type { Book } from "../../engine/book";
import type { EntryKind } from "../../engine/types";
import type { OutboxItem } from "../../data/types";
import { object } from "../../engine/validation";
import { formatMoney } from "../../lib/money";
import { kindLabels, personLabels } from "../describe";
import { dateLabel, money } from "./shared";

export const isEntryDraft = (item: OutboxItem) => item.fn === "post_entry" || item.fn === "update_entry";
const words = {
  save_person: "person",
  save_item: "item",
  save_account: "account",
  save_bill: "bill",
} as const;
/** The saved record a refused change was about, if it exists. */
export function changedRecord(book: Book, item: OutboxItem): { id: string; name: string } | undefined {
  const id = String(object(item.args.p).id ?? "");
  return item.fn === "save_person"
    ? book.people.get(id)
    : item.fn === "save_item"
      ? book.items.get(id)
      : item.fn === "save_account"
        ? book.accounts.get(id)
        : item.fn === "save_bill"
          ? book.bills.get(id)
          : undefined;
}
/** What a queued or refused change was meant to do, in the shop's words: "Archive Ahmed", "New customer: Ahmed". */
export function changeTitle(book: Book, item: OutboxItem): string {
  const p = object(item.args.p);
  if (item.fn in words) {
    const old = changedRecord(book, item),
      name = String(p.name ?? old?.name ?? "");
    if (!old)
      return `New ${item.fn === "save_person" ? (personLabels[p.kind as keyof typeof personLabels] ?? "person").toLowerCase() : words[item.fn as keyof typeof words]}: ${name}`;
    return p.archived === true
      ? `Archive ${old.name}`
      : p.archived === false
        ? `Restore ${old.name}`
        : `Change to ${old.name}`;
  }
  if (item.fn === "save_organization") return "Business details";
  if (item.fn === "save_profile") return "Your profile";
  if (item.fn === "close_books") return `Close books through ${dateLabel(String(item.args.p_through ?? ""))}`;
  if (item.fn === "reopen_books") return "Reopen books";
  const entry = book.entries.get(String(p.id ?? item.args.p_id)),
    kind = kindLabels[(p.kind ?? entry?.kind) as EntryKind] ?? "Entry",
    no = entry?.no ? ` #${entry.no}` : "";
  return item.fn === "delete_entry"
    ? `Delete ${kind}${no}`
    : item.fn === "restore_entry"
      ? `Restore ${kind}${no}`
      : item.fn === "update_entry"
        ? `Edit to ${kind}${no}`
        : kind;
}
/** A change that met a newer one on the same person or item: each field as it is saved now and as it was typed here. */
export function changeSides(book: Book, item: OutboxItem): { label: string; now: string; mine: string }[] {
  const record = changedRecord(book, item) as unknown as Record<string, unknown> | undefined,
    p = object(item.args.p);
  if (item.error?.code !== "conflict" || !item.was || !record) return [];
  const labels: Record<string, string> = {
    name: "Name",
    phone: "Phone",
    unit: "Unit",
    sale_price: "Sale price",
    note: "Note",
    income_account_id: "Income account",
  };
  const text = (key: string, v: unknown) =>
    key === "sale_price"
      ? money(Number(v))
      : key === "income_account_id"
        ? (book.accounts.get(String(v))?.name ?? "")
        : String(v ?? "").trim() || "Empty";
  return Object.keys(item.was)
    .filter(k => labels[k])
    .map(k => ({ label: labels[k]!, now: text(k, record[k]), mine: text(k, p[k]) }));
}
/** The values a refused change carried, one line per fact, so nothing typed is lost. */
export function changeFacts(item: OutboxItem): [string, string][] {
  const p = object(item.args.p),
    facts: [string, string][] = [];
  const text = (label: string, key: string) => {
    if (typeof p[key] === "string" && String(p[key]).trim() && key !== "photo_path")
      facts.push([label, String(p[key])]);
  };
  text("Name", "name");
  text("Phone", "phone");
  text("Unit", "unit");
  text("Address", "address");
  if (Number.isSafeInteger(p.sale_price)) facts.push(["Sale price", money(Number(p.sale_price))]);
  if (Number.isSafeInteger(p.amount)) facts.push(["Amount", formatMoney(Number(p.amount), { rs: true })]);
  text("Note", "note");
  if (typeof p.photo_path === "string") facts.push(["Photo", "New photo"]);
  return facts;
}

import type { Book } from "./book";
import type { Bill, Entry } from "./types";
import { object } from "./validation";

/** "2026-12" for a date or a month's first day. */
export const monthOf = (date: string) => date.slice(0, 7);
const firstOf = (month: string) => `${month}-01`;
function addMonths(month: string, n: number) {
  const [y, m] = month.split("-").map(Number) as [number, number],
    total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
}

/** The amount a bill asks for in a month: the new amount once its date has come; null when it changes every month. */
export function billAmount(bill: Bill, month: string): number | null {
  if (bill.amount === null) return null;
  return bill.next_from && bill.next_amount !== null && firstOf(month) >= bill.next_from
    ? bill.next_amount
    : bill.amount;
}

/** The expense that recorded a bill for a month, if there is one. `except` leaves out the entry being checked. */
export function billEntry(book: Book, bill: string, month: string, except?: string): Entry | undefined {
  for (const e of book.entries.values()) {
    if (e.deleted_at || e.kind !== "expense" || e.id === except) continue;
    const i = object(e.input);
    if (i.bill_id === bill && i.bill_month === month) return e;
  }
  return undefined;
}

/** What the last recorded month cost, to suggest when the amount changes every month. */
export function lastBillAmount(book: Book, bill: string): number | null {
  let last: Entry | undefined;
  for (const e of book.entries.values()) {
    if (e.deleted_at || e.kind !== "expense" || object(e.input).bill_id !== bill) continue;
    if (!last || String(object(e.input).bill_month) > String(object(last.input).bill_month)) last = e;
  }
  return last ? last.amount : null;
}

export type BillMonth = {
  bill: Bill;
  month: string;
  due: string;
  amount: number | null;
  suggested: number | null;
  /** recorded: done; late: past its day and not recorded; due: not yet its day. */
  state: "recorded" | "late" | "due";
  entry?: Entry;
  daysLeft: number;
};

/** Every active bill's months that still need recording, from its first month to this month (at most a year back),
 *  plus this month's, recorded or not, so the list always shows where each bill stands. */
export function billMonths(book: Book, today = book.today): BillMonth[] {
  const now = monthOf(today),
    result: BillMonth[] = [];
  for (const bill of book.bills.values()) {
    if (bill.archived_at || firstOf(monthOf(bill.starts_on)) > firstOf(now)) continue;
    const from =
      monthOf(bill.starts_on) > addMonths(now, -11) ? monthOf(bill.starts_on) : addMonths(now, -11);
    const suggested = lastBillAmount(book, bill.id);
    for (let month = from; month <= now; month = addMonths(month, 1)) {
      const entry = billEntry(book, bill.id, month),
        due = `${month}-${String(bill.due_day).padStart(2, "0")}`;
      if (entry && month !== now) continue;
      const daysLeft = Math.round((Date.parse(due) - Date.parse(today)) / 86400000);
      result.push({
        bill,
        month,
        due,
        amount: billAmount(bill, month),
        suggested,
        entry,
        daysLeft,
        state: entry ? "recorded" : daysLeft < 0 ? "late" : "due",
      });
    }
  }
  const order = { late: 0, due: 1, recorded: 2 };
  return result.sort(
    (a, b) =>
      order[a.state] - order[b.state] || a.due.localeCompare(b.due) || a.bill.name.localeCompare(b.bill.name),
  );
}

/** Bills to remind about now: late ones, and this month's within a week of their day. */
export function billsToRecord(book: Book, today = book.today) {
  return billMonths(book, today).filter(m => m.state === "late" || (m.state === "due" && m.daysLeft <= 7));
}

export const monthName = (month: string) =>
  new Intl.DateTimeFormat("en-PK", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${month}-01T00:00:00Z`),
  );

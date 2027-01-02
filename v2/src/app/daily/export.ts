import type { Book } from "../../engine/book";
import type { Entry, Person } from "../../engine/types";
import { personStatement } from "../../engine/daily-reports";
import { describeEntry, personLabels } from "../describe";
import { contentOf } from "../../data/book-store";
import { openPrint, pageHtml, periodText } from "./print";
import { dateLabel, money } from "./shared";
export function csvCell(value: unknown): string {
  if (typeof value === "number") return String(value);
  const text = String(value ?? "");
  // Plain decimal amounts (including negative balances) stay numbers; anything else that could start a formula is neutralised.
  if (/^-?\d+(?:\.\d+)?$/.test(text)) return text;
  return `"${text.replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;
}
export const csv = (rows: unknown[][]) => "\ufeff" + rows.map(row => row.map(csvCell).join(",")).join("\r\n");
export function decimalMoney(paisa: number): string {
  if (!Number.isSafeInteger(paisa)) throw new RangeError("Money must be safe integer paisa");
  const n = BigInt(paisa),
    a = n < 0n ? -n : n;
  return `${n < 0n ? "-" : ""}${a / 100n}.${String(a % 100n).padStart(2, "0")}`;
}
/** The entry's number for a file or a printed page, with a mark while it, or a change to it, is only on this device. */
export const entryNo = (e: Entry): string | number =>
  !e.pending ? (e.no ?? "") : e.no ? `${e.no}, waiting to sync` : "Waiting to sync";
export function transactionsCsv(book: Book, entries: Entry[]) {
  return csv([
    [
      "Entry",
      "Date",
      "Type",
      "Description",
      "Person",
      "Account code",
      "Account",
      "Debit",
      "Credit",
      "Status",
    ],
    ...entries.flatMap(e => {
      const d = describeEntry(book, e);
      return (book.lines.get(e.id) ?? []).map(l => [
        e.no ?? "Waiting to sync",
        e.date,
        e.kind,
        d.title,
        l.person_id ? book.people.get(l.person_id)?.name : "",
        book.accounts.get(l.account_id)?.code,
        book.accounts.get(l.account_id)?.name,
        decimalMoney(l.debit),
        decimalMoney(l.credit),
        e.pending ? "Waiting to sync" : "Confirmed",
      ]);
    }),
  ]);
}
/** What a customer or supplier is given: only entries the server confirmed, and how many are left out. `book` is
 *  what this device shows, `confirmed` the same books without anything that still waits. */
export function statementOf(book: Book, confirmed: Book, person: Person) {
  const waiting = [...book.entries.values()].filter(e => {
    const sent = confirmed.entries.get(e.id);
    if (!e.pending || !(e.person_ids.includes(person.id) || sent?.person_ids.includes(person.id)))
      return false;
    return (
      !sent ||
      !!sent.deleted_at !== !!e.deleted_at ||
      JSON.stringify(contentOf(sent)) !== JSON.stringify(contentOf(e))
    );
  }).length;
  const period = { from: "2000-01-01", to: book.today };
  const { rows, closing } = confirmed.people.has(person.id)
    ? personStatement(confirmed, person, period)
    : { rows: [], closing: 0 };
  return {
    closing,
    waiting,
    from: rows.find(r => r.entry_id)?.date ?? book.today,
    to: book.today,
    note: waiting
      ? `${waiting} ${waiting === 1 ? "entry" : "entries"} waiting to sync, not in this statement`
      : "",
    rows: rows
      .filter(r => r.entry_id)
      .map(r => {
        const e = confirmed.entries.get(r.entry_id!)!;
        return {
          date: r.date,
          no: e.no ?? "",
          details: describeEntry(confirmed, e).title,
          account: r.account_id ? (confirmed.accounts.get(r.account_id)?.name ?? "") : "",
          debit: r.debit,
          credit: r.credit,
          balance: r.balance,
        };
      }),
  };
}
type Statement = ReturnType<typeof statementOf>;
export function statementCsv(s: Statement) {
  return csv([
    ["Date", "No", "Details", "Account", "Debit", "Credit", "Balance"],
    ...s.rows.map(r => [
      r.date,
      r.no,
      r.details,
      r.account,
      decimalMoney(r.debit),
      decimalMoney(r.credit),
      decimalMoney(r.balance),
    ]),
    [s.to, "", "Closing balance", "", "", "", decimalMoney(s.closing)],
    ...(s.note ? [["", "", s.note]] : []),
  ]);
}
/** A name that is safe in a file name on any computer; letters of every script stay. */
export const fileName = (text: string) =>
  text
    .normalize("NFC")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase() || "person";
export function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export const reminderText = (name: string, business: string, balance: number) =>
  `Assalam o Alaikum ${name}. Balance with ${business}: ${money(Math.abs(balance))}${balance > 0 ? " due" : ""}.`;
/** The closing line in words, so nobody has to know what a minus means: "Ahmed Khan owes Rs 4,500". */
const closingWords = (person: Person, business: string, closing: number) =>
  !closing
    ? "Nothing is owed"
    : closing > 0
      ? `${person.name} owes ${money(closing)}`
      : `${business} owes ${person.name} ${money(-closing)}`;
export function statementPrintHtml(book: Book, person: Person, s: Statement) {
  return pageHtml(book, {
    title: `Statement · ${person.name}`,
    about: [personLabels[person.kind], person.phone].filter(Boolean).join(" · "),
    period: periodText(s.from, s.to),
    headings: ["Date", "No", "Details", "Account", "Debit (Rs)", "Credit (Rs)", "Balance (Rs)"],
    numeric: 4,
    rows: s.rows.map(r => [
      dateLabel(r.date),
      r.no,
      r.details,
      r.account,
      decimalMoney(r.debit),
      decimalMoney(r.credit),
      decimalMoney(r.balance),
    ]),
    closing: closingWords(person, book.organization.name, s.closing),
    waiting: s.note && `${s.note}.`,
  });
}
export const printStatement = (book: Book, person: Person, s: Statement) =>
  openPrint(statementPrintHtml(book, person, s));

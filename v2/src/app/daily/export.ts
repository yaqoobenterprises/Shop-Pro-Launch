import type { Book } from "../../engine/book";
import type { Entry, Person } from "../../engine/types";
import { personStatement } from "../../engine/daily-reports";
import { describeEntry } from "../describe";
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
  const n = BigInt(paisa), a = n < 0n ? -n : n;
  return `${n < 0n ? "-" : ""}${a / 100n}.${String(a % 100n).padStart(2, "0")}`;
}
export function transactionsCsv(book: Book, entries: Entry[]) {
  return csv([["Entry", "Date", "Type", "Description", "Person", "Account code", "Account", "Debit", "Credit"], ...entries.flatMap(e => {
    const d = describeEntry(book, e);
    return (book.lines.get(e.id) ?? []).map(l => [e.no ?? "Waiting to sync", e.date, e.kind, d.title, l.person_id ? book.people.get(l.person_id)?.name : "", book.accounts.get(l.account_id)?.code, book.accounts.get(l.account_id)?.name, decimalMoney(l.debit), decimalMoney(l.credit)]);
  })]);
}
export function statementCsv(book: Book, person: Person) {
  const statement = personStatement(book, person, { from: "2000-01-01", to: book.today });
  return csv([["Date", "No", "Details", "Account", "Debit", "Credit", "Balance"], ...statement.rows.map(r => [r.date, r.entry_no ?? "", r.entry_id ? describeEntry(book, book.entries.get(r.entry_id)!).title : r.memo, r.account_id ? book.accounts.get(r.account_id)?.name : "", decimalMoney(r.debit), decimalMoney(r.credit), decimalMoney(r.balance)])]);
}
export function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a"); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export const reminderText = (name: string, business: string, balance: number) => `Assalam o Alaikum ${name}. Balance with ${business}: ${money(Math.abs(balance))}${balance > 0 ? " due" : ""}.`;
const escape = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export function statementPrintHtml(book: Book, person: Person) {
  const report = personStatement(book, person, { from: "2000-01-01", to: book.today });
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Statement · ${escape(person.name)}</title><body><h1>${escape(book.organization.name)}</h1><h2>Statement · ${escape(person.name)}</h2><p>Printed ${escape(dateLabel(book.today))}</p><table><thead><tr>${["Date", "No", "Details", "Account", "Debit (Rs)", "Credit (Rs)", "Balance (Rs)"].map(h => `<th>${h}</th>`).join("")}</tr></thead><tbody>${report.rows.map(r => `<tr>${[dateLabel(r.date), r.entry_no ?? "", r.entry_id ? describeEntry(book, book.entries.get(r.entry_id)!).title : r.memo, r.account_id ? book.accounts.get(r.account_id)?.name : "", decimalMoney(r.debit), decimalMoney(r.credit), decimalMoney(r.balance)].map(v => `<td>${escape(v)}</td>`).join("")}</tr>`).join("")}</tbody></table><p>Closing balance: ${escape(money(report.closing))}</p></body></html>`;
}
export function printStatement(book: Book, person: Person) {
  const page = window.open("", "_blank");
  if (!page) return false;
  page.opener = null; page.document.write(statementPrintHtml(book, person)); page.document.close(); page.focus(); page.print(); return true;
}

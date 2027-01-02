import type { Book } from "../../engine/book";
import type { Entry } from "../../engine/types";
import { compare } from "../../engine/indexes";
import { flowTotals, type Period } from "../../engine/daily-reports";
import { formatMoney } from "../../lib/money";
import { describeEntry } from "../describe";
import { decimalMoney } from "./export";
export const transactionTypes = [
  ["all", "All"],
  ["sale", "Sales"],
  ["purchase", "Purchases"],
  ["expense", "Expenses"],
  ["return", "Returns"],
  ["payment", "Payments"],
  ["transfer", "Transfers"],
  ["capital", "Capital"],
  ["loan", "Loans"],
  ["journal", "Journal"],
] as const;
export function transactionIndex(book: Book) {
  return [...book.entries.values()]
    .sort(compare)
    .reverse()
    .map(entry => {
      const d = describeEntry(book, entry),
        accounts = [
          ...new Set((book.lines.get(entry.id) ?? []).map(l => book.accounts.get(l.account_id)?.name ?? "")),
        ].join(" · ");
      const search = [
        entry.no,
        d.title,
        d.sub,
        d.who,
        entry.memo,
        formatMoney(entry.amount),
        decimalMoney(entry.amount),
        accounts,
      ]
        .join(" ")
        .toLowerCase();
      return {
        entry,
        description: d,
        accounts,
        search,
        signedAmount: formatMoney(d.flow === "out" ? -d.amount : d.amount, { sign: d.flow !== "none" }),
      };
    });
}
export function filterTransactions(
  index: ReturnType<typeof transactionIndex>,
  q: string,
  type: string,
  period: Period,
  showDeleted = false,
) {
  const search = q.trim().toLowerCase().replace(/^#/, "");
  const types: Record<string, string[]> = {
    return: ["sale_return", "purchase_return"],
    payment: ["receive", "pay"],
    capital: ["owner_in", "owner_out"],
    loan: ["loan_in", "loan_out"],
    journal: ["journal", "opening", "close"],
  };
  return index.filter(
    ({ entry: e, search: text }) =>
      (!e.deleted_at || showDeleted) &&
      e.date >= period.from &&
      e.date <= period.to &&
      (type === "all" || (types[type] ?? [type]).includes(e.kind)) &&
      (!search || text.includes(search)),
  );
}
export function groupedTransactions(book: Book, entries: Entry[]) {
  const days = new Map<string, Entry[]>();
  for (const e of entries) {
    const day = days.get(e.date);
    if (day) day.push(e);
    else days.set(e.date, [e]);
  }
  return [...days].map(([date, entries]) => ({ date, entries, ...flowTotals(book, entries) }));
}

import type { Book } from "../engine/book";
import type { Entry, EntryKind } from "../engine/types";
import { entryFlow } from "../engine/daily-reports";
import { object } from "../engine/validation";
export const personLabels = { customer: "Customer", supplier: "Supplier", lender: "Lender" };
export const kindLabels: Record<EntryKind, string> = {
  sale: "Sale",
  purchase: "Purchase",
  expense: "Expense",
  receive: "Payment in",
  pay: "Payment out",
  transfer: "Transfer",
  owner_in: "Capital in",
  owner_out: "Drawings",
  loan_in: "Loan in",
  loan_out: "Loan repaid",
  stock_adjust: "Stock adjustment",
  opening: "Opening balance",
  journal: "Journal entry",
  close: "Closing entry",
  sale_return: "Sale return",
  purchase_return: "Purchase return",
};
export function describeEntry(
  book: Book,
  entry: Entry,
): { title: string; who: string; sub: string; flow: "in" | "out" | "none"; amount: number } {
  const i = object(entry.input),
    account = book.accounts.get(String(i.income_account_id ?? i.expense_account_id ?? i.account_id ?? ""));
  const who = entry.person_ids
    .map(id => book.people.get(id)?.name ?? "")
    .filter(Boolean)
    .join(", ");
  const money = book.accounts.get(String(i.money_account_id ?? i.from_account_id ?? ""));
  const to = book.accounts.get(String(i.to_account_id ?? ""));
  const item =
    entry.kind === "opening" && typeof i.item_id === "string" ? book.items.get(i.item_id) : undefined;
  if (item)
    return {
      title: `Opening stock · ${item.name}`,
      who: "",
      sub: [kindLabels.opening, entry.memo !== "Opening stock" ? entry.memo : ""].filter(Boolean).join(" · "),
      flow: "none",
      amount: entry.amount,
    };
  const title =
    entry.kind === "sale_return" || entry.kind === "purchase_return"
      ? kindLabels[entry.kind]
      : account && ["sale", "expense"].includes(entry.kind)
        ? account.name
        : kindLabels[entry.kind];
  // A note that only repeats the title or the kind ("Opening balance · Opening balance") is left out.
  const memo = entry.memo && entry.memo !== title && entry.memo !== kindLabels[entry.kind] ? entry.memo : "";
  return {
    title,
    who,
    sub: [
      kindLabels[entry.kind],
      entry.kind === "transfer"
        ? `${money?.name ?? ""} → ${to?.name ?? ""}`
        : (money?.name ?? (who && entry.kind !== "opening" ? "Credit" : "")),
      memo,
    ]
      .filter(Boolean)
      .join(" · "),
    flow: entryFlow(book, entry),
    amount: entry.amount,
  };
}

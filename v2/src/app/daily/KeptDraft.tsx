import type { Book } from "../../engine/book";
import type { EntryKind } from "../../engine/types";
import type { OutboxItem } from "../../data/types";
import { inputFromSql, object } from "../../engine/validation";
import { formatMoney } from "../../lib/money";
import { formatQty } from "../../lib/qty";
import { Button } from "../../ui/Button";
import { kindLabels } from "../describe";
import { dateLabel, money } from "./shared";

/** What the person had entered, in the words of the form, one line per fact. */
export function draftFacts(book: Book, request: Record<string, unknown>): [string, string][] {
  const i = object(inputFromSql(request.input)),
    facts: [string, string][] = [];
  const account = (id: unknown) => book.accounts.get(String(id ?? ""))?.name ?? "Unknown account",
    person = (id: unknown) => book.people.get(String(id ?? ""))?.name ?? "Unknown person";
  const add = (label: string, value: string) => {
    if (value) facts.push([label, value]);
  };
  if (typeof request.kind === "string") add("Type", kindLabels[request.kind as EntryKind] ?? "");
  if (typeof request.date === "string") add("Date", dateLabel(request.date));
  if (Number.isSafeInteger(i.amount)) add("Amount", money(Number(i.amount)));
  if (Array.isArray(i.items))
    for (const raw of i.items) {
      const r = object(raw),
        item = book.items.get(String(r.item_id ?? ""));
      add(
        "Item",
        `${formatQty(Number(r.qtyMilli))} × ${item?.name ?? "Unknown item"} ${Number.isSafeInteger(r.amount) ? `for ${money(Number(r.amount))}` : `at ${money(Number(r.unit_price ?? r.unit_cost ?? 0))}`}`,
      );
    }
  if (i.income_account_id) add("Income account", account(i.income_account_id));
  if (i.expense_account_id) add("Expense account", account(i.expense_account_id));
  if (i.from_account_id) add("From", account(i.from_account_id));
  if (i.to_account_id) add("To", account(i.to_account_id));
  if (i.money_account_id) add("Cash or bank", account(i.money_account_id));
  else if (i.money_account_id === null) add("Cash or bank", "Credit");
  if (i.person_id) add("Person", person(i.person_id));
  if (Array.isArray(i.lines))
    for (const raw of i.lines) {
      const l = object(raw),
        debit = Number(l.debit ?? 0),
        credit = Number(l.credit ?? 0);
      add(
        debit ? "Debit" : "Credit",
        `${account(l.account_id)}${l.person_id ? ` · ${person(l.person_id)}` : ""} ${formatMoney(debit || credit, { rs: true })}`,
      );
    }
  if (typeof request.memo === "string") add("Note", request.memo);
  return facts;
}
/** Two people changed one entry: the form shows the saved version, this shows yours and can put it back in the form. */
export function KeptDraft({
  book,
  rejected,
  onUse,
  busy,
}: {
  book: Book;
  rejected: OutboxItem;
  onUse: () => void;
  busy?: boolean;
}) {
  const facts = draftFacts(book, object(rejected.args.p));
  return (
    <section className="kept-draft" aria-label="Your changes">
      <h3>Your changes</h3>
      <p className="meta">The form shows the entry as it is saved now. This is what you had entered.</p>
      <dl>
        {facts.map(([label, value], n) => (
          <div key={n}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <Button disabled={busy} onClick={onUse}>
        Use my changes
      </Button>
    </section>
  );
}

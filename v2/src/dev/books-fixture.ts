import { sampleBook } from "./daily-fixture";
import type { Person } from "../engine/types";
export function booksSampleBook() {
  const book = sampleBook(),
    customer = [...book.people.values()].find(p => p.kind === "customer")!,
    cash = book.roleAccount("cash").id;
  const income = [...book.accounts.values()].find(a => a.code === 4010)!.id,
    expense = [...book.accounts.values()].find(a => a.code === 5020)!.id;
  let no = 100;
  for (const [date, name, amount] of [
    ["2026-09-20", "Nadeem Ahmed", 850000],
    ["2026-09-21", "Usman Ali", 350000],
    ["2026-11-19", "Sana Malik", 275000],
    ["2026-11-20", "Farhan Akhtar", 120000],
  ] as const) {
    const person: Person = { ...customer, id: crypto.randomUUID(), name };
    book.people.set(person.id, person);
    book.post(
      {
        id: crypto.randomUUID(),
        kind: "sale",
        date,
        memo: "Credit sale",
        input: { income_account_id: income, person_id: person.id, amount },
      },
      { no: ++no, created_at: "2026-12-20T10:00:00Z" },
    );
  }
  for (const month of [9, 10, 11]) {
    const date = `2026-${String(month).padStart(2, "0")}-15`;
    book.post(
      {
        id: crypto.randomUUID(),
        kind: "sale",
        date,
        input: { amount: 155000, income_account_id: income, money_account_id: cash },
      },
      { no: ++no, created_at: "2026-12-20T10:00:00Z" },
    );
    book.post(
      {
        id: crypto.randomUUID(),
        kind: "expense",
        date,
        input: { amount: 25000, expense_account_id: expense, money_account_id: cash },
      },
      { no: ++no, created_at: "2026-12-20T10:00:00Z" },
    );
  }
  return book;
}

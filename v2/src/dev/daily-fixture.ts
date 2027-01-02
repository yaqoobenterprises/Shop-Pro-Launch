// Synthetic data shared by daily screenshots and engine/component regressions.
import fixture from "./shell-fixture.json";
import { Book, type BookRows } from "../engine/book";
import type { Draft } from "../engine/types";
import type { PullPage } from "../data/types";
import { inputToSql } from "../engine/validation";
import { formatQty } from "../lib/qty";
export function dailyRows(): BookRows {
  const rows = structuredClone(fixture) as unknown as BookRows;
  rows.people[0]!.name = "Ahmed Khan";
  rows.people[0]!.phone = "0300 1234567";
  rows.people[1]!.name = "Hassan Wholesale";
  rows.people[2]!.name = "Ali Raza";
  rows.items[0]!.name = "Basmati rice";
  rows.items[0]!.unit = "kg";
  rows.items[0]!.sale_price = 24000;
  rows.items.push({
    ...rows.items[0]!,
    id: "c8523344-8bb3-4ea3-bf83-89cc21588616",
    name: "Cooking oil",
    unit: "litre",
    sale_price: 49000,
  });
  rows.accounts.find(a => a.role === "bank")!.name = "Meezan Bank";
  return rows;
}
export function sampleBook(empty = false) {
  const book = new Book(dailyRows(), { today: "2026-12-20", now: () => "2026-12-20T10:00:00Z" });
  if (empty) return book;
  const cash = book.roleAccount("cash").id,
    bank = [...book.accounts.values()].find(a => a.role === "bank")!.id,
    income = [...book.accounts.values()].find(a => a.code === 4010)!.id,
    expense = [...book.accounts.values()].find(a => a.code === 5020)!.id;
  const customer = [...book.people.values()].find(p => p.kind === "customer")!.id,
    supplier = [...book.people.values()].find(p => p.kind === "supplier")!.id;
  const items = [...book.items.values()];
  let n = 0;
  const post = (kind: Draft["kind"], input: unknown, date = "2026-12-20", memo = "") =>
    book.post(
      { id: crypto.randomUUID(), kind, input, date, memo },
      { no: ++n, created_at: `2026-12-20T09:${String(n).padStart(2, "0")}:00Z` },
    );
  post("opening", { account_id: cash, amount: 6000000 }, "2026-10-01");
  post("owner_in", { money_account_id: bank, amount: 2000000 }, "2026-10-01");
  post(
    "sale",
    { income_account_id: income, person_id: customer, amount: 450000 },
    "2026-11-01",
    "October credit",
  );
  post("receive", { money_account_id: cash, person_id: customer, amount: 650000 }, "2026-12-01");
  post(
    "purchase",
    {
      money_account_id: cash,
      items: items.map(i => ({ item_id: i.id, qtyMilli: 20000, unit_cost: i.sale_price - 4000 })),
    },
    "2026-12-01",
  );
  post("expense", { expense_account_id: expense, person_id: supplier, amount: 700000 }, "2026-12-02");
  for (let day = 3; day <= 19; day++) {
    post(
      "sale",
      { income_account_id: income, money_account_id: cash, amount: 180000 + day * 7500 },
      `2026-12-${String(day).padStart(2, "0")}`,
    );
    if (day % 3 === 0)
      post(
        "expense",
        { expense_account_id: expense, money_account_id: cash, amount: 42000 + day * 2000 },
        `2026-12-${String(day).padStart(2, "0")}`,
      );
  }
  post(
    "sale",
    { income_account_id: income, money_account_id: cash, amount: 155000 },
    undefined,
    "Counter sale",
  );
  post(
    "expense",
    { expense_account_id: expense, money_account_id: bank, amount: 35000 },
    undefined,
    "Delivery",
  );
  post(
    "sale",
    { income_account_id: income, person_id: customer, amount: 650000 },
    undefined,
    "Weekly groceries",
  );
  return book;
}
export function bookPage(book: Book): PullPage {
  return {
    cursor: 1,
    more: false,
    organization: book.organization,
    accounts: [...book.accounts.values()],
    people: [...book.people.values()],
    items: [...book.items.values()],
    entries: [...book.entries.values()].map(e => ({
      ...e,
      pending: false,
      input: inputToSql(e.input),
      lines: (book.lines.get(e.id) ?? []).map(({ qtyMilli, ...l }) => ({
        ...l,
        qty: qtyMilli === null ? null : formatQty(qtyMilli),
      })),
    })),
  };
}
export function transactionVolumeBook(count: number) {
  const book = new Book(dailyRows(), { today: "2026-12-20" }),
    cash = book.roleAccount("cash").id,
    income = [...book.accounts.values()].find(a => a.code === 4010)!.id;
  for (let n = 1; n <= count; n++)
    book.post(
      {
        id: crypto.randomUUID(),
        kind: "sale",
        date: "2026-12-20",
        memo: `Counter ${n}`,
        input: { amount: 5050 + n, income_account_id: income, money_account_id: cash },
      },
      { no: n, created_at: "2026-12-20T00:00:00Z" },
    );
  return book;
}

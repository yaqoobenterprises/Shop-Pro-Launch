import { expect, it } from "vitest";
import { Book } from "../src/engine/book";
import type { Bill } from "../src/engine/types";
import { sampleBook } from "../src/dev/daily-fixture";
import { billAmount, billMonths, billsToRecord, lastBillAmount, monthName } from "../src/engine/bills";

function withBills(today: string, bills: Partial<Bill>[]) {
  const base = sampleBook(true),
    rent = [...base.accounts.values()].find(a => a.code === 5020)!.id,
    supplier = [...base.people.values()].find(p => p.kind === "supplier")!.id;
  const rows = {
    organization: base.organization,
    accounts: [...base.accounts.values()],
    people: [...base.people.values()],
    items: [...base.items.values()],
    bills: bills.map(
      (b, n) =>
        ({
          id: `00000000-0000-4000-8000-00000000000${n}`,
          org_id: base.organization.id,
          name: `Bill ${n}`,
          expense_account_id: rent,
          person_id: supplier,
          amount: 1000000,
          due_day: 1,
          starts_on: "2026-12-01",
          next_amount: null,
          next_from: null,
          note: null,
          archived_at: null,
          created_at: "",
          updated_at: "",
          version: 1,
          ...b,
        }) as Bill,
    ),
  };
  return { book: new Book(rows, { today }), rent, supplier };
}
it("a fixed bill asks for its new amount from the month it changes", () => {
  const { book } = withBills("2026-12-22", [{ next_amount: 1200000, next_from: "2027-01-01" }]);
  const bill = [...book.bills.values()][0]!;
  expect([billAmount(bill, "2026-12"), billAmount(bill, "2027-01"), billAmount(bill, "2027-06")]).toEqual([
    1000000, 1200000, 1200000,
  ]);
  expect(billAmount({ ...bill, amount: null, next_amount: null, next_from: null }, "2026-12")).toBeNull();
  expect(monthName("2027-01")).toBe("January 2027");
});
it("months that still need recording, late first; a recorded month drops off once a new month starts", () => {
  const { book, rent, supplier } = withBills("2027-02-10", [
    { name: "Rent", next_amount: 1200000, next_from: "2027-01-01" },
    { name: "Electricity", amount: null, due_day: 20 },
  ]);
  const [rentBill, power] = [...book.bills.values()];
  let months = billMonths(book);
  expect(months.map(m => [m.bill.name, m.month, m.state, m.amount])).toEqual([
    ["Rent", "2026-12", "late", 1000000],
    ["Electricity", "2026-12", "late", null],
    ["Rent", "2027-01", "late", 1200000],
    ["Electricity", "2027-01", "late", null],
    ["Rent", "2027-02", "late", 1200000],
    ["Electricity", "2027-02", "due", null],
  ]);
  expect(months.find(m => m.bill.name === "Electricity" && m.month === "2027-02")!.daysLeft).toBe(10);
  // Recording December's electricity: that month drops off and its amount becomes the suggestion.
  book.post({
    id: crypto.randomUUID(),
    kind: "expense",
    date: "2026-12-20",
    input: {
      amount: 690000,
      expense_account_id: power!.expense_account_id,
      person_id: supplier,
      money_account_id: null,
      bill_id: power!.id,
      bill_month: "2026-12",
    },
  });
  book.post({
    id: crypto.randomUUID(),
    kind: "expense",
    date: "2027-02-01",
    input: {
      amount: 1200000,
      expense_account_id: rent,
      person_id: supplier,
      money_account_id: null,
      bill_id: rentBill!.id,
      bill_month: "2027-02",
    },
  });
  months = billMonths(book);
  expect(months.some(m => m.bill.name === "Electricity" && m.month === "2026-12")).toBe(false);
  expect(months.find(m => m.bill.name === "Rent" && m.month === "2027-02")!.state).toBe("recorded");
  expect(lastBillAmount(book, power!.id)).toBe(690000);
  expect(months.every(m => m.suggested === (m.bill.id === power!.id ? 690000 : 1200000))).toBe(true);
  // Reminders: late months and this month's within a week; a recorded month is not a reminder.
  expect(billsToRecord(book).map(m => `${m.bill.name} ${m.month}`)).toEqual([
    "Rent 2026-12",
    "Rent 2027-01",
    "Electricity 2027-01",
  ]);
  expect(billsToRecord(book, "2027-02-14").map(m => `${m.bill.name} ${m.month}`)).toContain(
    "Electricity 2027-02",
  );
});
it("archived bills, bills that start later, and more than a year back are left out", () => {
  const { book } = withBills("2028-06-05", [
    { archived_at: "2027-01-01T00:00:00Z" },
    { starts_on: "2028-07-01" },
    { starts_on: "2026-01-01" },
  ]);
  const months = billMonths(book);
  expect(new Set(months.map(m => m.bill.name))).toEqual(new Set(["Bill 2"]));
  expect(months.map(m => m.month)).toEqual(
    Array.from({ length: 12 }, (_, n) => {
      const t = 2027 * 12 + 6 + n;
      return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
    }),
  );
});

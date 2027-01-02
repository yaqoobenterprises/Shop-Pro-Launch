// Release 1 (27 Dec 2026): paper and files never pass waiting work off as confirmed.
import { describe, expect, it } from "vitest";
import { sampleBook } from "../src/dev/daily-fixture";
import {
  entryNo,
  fileName,
  statementCsv,
  statementOf,
  statementPrintHtml,
  transactionsCsv,
} from "../src/app/daily/export";
import { includesWaiting, pageHtml, periodText } from "../src/app/daily/print";
import { receiptHtml, receiptOf } from "../src/app/daily/EntryReceipt";

/** Two devices' worth of the same shop: what the server confirmed, and this device with work that still waits. */
function shop() {
  const confirmed = sampleBook(),
    book = confirmed.fork(),
    ahmed = [...book.people.values()].find(p => p.kind === "customer")!;
  const income = [...book.accounts.values()].find(a => a.code === 4010)!.id,
    cash = book.roleAccount("cash").id;
  const groceries = [...book.entries.values()].find(e => e.memo === "Weekly groceries")!;
  return { confirmed, book, ahmed, income, cash, groceries };
}
describe("statement for a customer", () => {
  it("leaves out a new sale, an edit and a delete that wait, counts them, and closes on the confirmed balance", () => {
    const { confirmed, book, ahmed, income, groceries } = shop(),
      paid = [...book.entries.values()].find(e => e.kind === "receive")!;
    book.post({
      id: crypto.randomUUID(),
      kind: "sale",
      date: "2026-12-20",
      input: { person_id: ahmed.id, income_account_id: income, amount: 100000 },
    });
    book.update(groceries.id, {
      date: groceries.date,
      memo: groceries.memo,
      input: { ...(groceries.input as object), amount: 700000 },
    });
    book.remove(paid.id);
    const s = statementOf(book, confirmed, ahmed);
    expect(s).toMatchObject({
      closing: 450000,
      waiting: 3,
      from: "2026-11-01",
      note: "3 entries waiting to sync, not in this statement",
    });
    expect(s.rows.reduce((n, r) => n + r.debit - r.credit, 0)).toBe(450000);
    expect(s.rows.every(r => typeof r.no === "number")).toBe(true);
    const lines = statementCsv(s).split("\r\n");
    expect(lines.at(-1)).toBe('"","","3 entries waiting to sync, not in this statement"');
    expect(lines.at(-2)).toContain('"Closing balance"');
    expect(lines.at(-2)).toMatch(/,4500\.00$/);
    // The count sits at the bottom, under the closing balance.
    expect(statementPrintHtml(book, ahmed, s)).toMatch(
      /owes Rs 4,500<\/p><p class="w">3 entries waiting to sync, not in this statement\.<\/p><\/body>/,
    );
  });
  it("has no waiting line when everything is confirmed, and does not count someone else's waiting work", () => {
    const { confirmed, book, ahmed, income, cash } = shop();
    book.post({
      id: crypto.randomUUID(),
      kind: "sale",
      date: "2026-12-20",
      input: { money_account_id: cash, income_account_id: income, amount: 100000 },
    });
    const s = statementOf(book, confirmed, ahmed);
    expect(s).toMatchObject({ waiting: 0, note: "" });
    expect(statementCsv(s)).not.toContain("waiting");
    expect(statementPrintHtml(book, ahmed, s)).not.toContain("waiting");
  });
  it("a person who is themselves still waiting gets an empty statement that says so", () => {
    const { confirmed, book, income } = shop(),
      id = crypto.randomUUID();
    book.people.set(id, { ...[...book.people.values()][0]!, id, name: "New customer" });
    book.post({
      id: crypto.randomUUID(),
      kind: "sale",
      date: "2026-12-20",
      input: { person_id: id, income_account_id: income, amount: 5000 },
    });
    const s = statementOf(book, confirmed, book.people.get(id)!);
    expect(s).toMatchObject({ rows: [], closing: 0, waiting: 1 });
    expect(statementPrintHtml(book, book.people.get(id)!, s)).toContain("Nothing is owed");
  });
});
describe("other files and printed pages", () => {
  it("transactions CSV and ledger rows mark new and changed entries that wait", () => {
    const { book, income, cash, groceries } = shop();
    const fresh = book.post({
      id: crypto.randomUUID(),
      kind: "sale",
      date: "2026-12-20",
      input: { money_account_id: cash, income_account_id: income, amount: 100 },
    });
    const changed = book.update(groceries.id, { memo: "Groceries" }),
      rows = transactionsCsv(book, [fresh, changed]).split("\r\n");
    expect(rows[1]).toMatch(/^"Waiting to sync".*"Waiting to sync"$/);
    expect(rows[3]).toMatch(new RegExp(`^${groceries.no},.*"Waiting to sync"$`));
    expect(transactionsCsv(book, [{ ...[...book.entries.values()][0]!, pending: false }])).toMatch(
      /"Confirmed"$/,
    );
    expect([entryNo(fresh), entryNo(changed)]).toEqual([
      "Waiting to sync",
      `${groceries.no}, waiting to sync`,
    ]);
  });
  it("a report page names the shop, the dates, the time and what waits, and escapes everything", () => {
    const { book } = shop(),
      page = pageHtml(book, {
        title: "Ledger · <b>",
        period: periodText("2026-12-01", "2026-12-20"),
        headings: ["A", "B"],
        numeric: 1,
        rows: [["<i>", "1.00"]],
        waiting: includesWaiting(2),
      });
    expect(page).toContain(book.organization.name);
    expect(page).toContain("1 Dec 2026 to 20 Dec 2026 · Printed ");
    expect(page).toContain("Includes 2 entries waiting to sync. Not confirmed yet.");
    expect(page).toContain("&lt;i&gt;");
    expect(page).not.toContain("<i>");
    expect([
      includesWaiting(0),
      periodText("2000-01-01", "2026-12-20"),
      periodText("2000-01-01", "9999-12-31"),
      periodText("2026-12-20", "2026-12-20"),
    ]).toEqual(["", "Up to 20 Dec 2026", "All dates", "20 Dec 2026"]);
  });
  it("a receipt names a supplier or lender correctly and says when it is not confirmed", () => {
    const { book, cash } = shop(),
      of = (kind: string) => [...book.people.values()].find(p => p.kind === kind)!.id;
    const pay = book.post({
      id: crypto.randomUUID(),
      kind: "pay",
      date: "2026-12-20",
      input: { person_id: of("supplier"), money_account_id: cash, amount: 5000 },
    });
    const loan = book.post({
      id: crypto.randomUUID(),
      kind: "loan_in",
      date: "2026-12-20",
      input: { person_id: of("lender"), money_account_id: cash, amount: 5000 },
    });
    const own = book.post({
      id: crypto.randomUUID(),
      kind: "owner_in",
      date: "2026-12-20",
      input: { money_account_id: cash, amount: 5000 },
    });
    expect([pay, loan, own].map(e => receiptOf(book, e).personLabel)).toEqual(["Supplier", "Lender", ""]);
    const html = receiptHtml(receiptOf(book, pay));
    expect(html).toContain("<dt>Supplier</dt>");
    expect(html).not.toContain("Customer");
    expect(html).toContain("Waiting to sync. Not confirmed yet.");
    expect(html).not.toContain("Thank you");
    expect(receiptHtml(receiptOf(book, { ...pay, pending: false, no: 9 }))).toContain("Thank you");
  });
  it("file names are safe and keep Urdu letters", () => {
    expect([fileName("Ahmed / Khan & Sons."), fileName("احمد خان"), fileName("///")]).toEqual([
      "ahmed-khan-sons",
      "احمد-خان",
      "person",
    ]);
  });
});

import { describe, expect, it } from "vitest";
import { performance } from "node:perf_hooks";
import { mkdirSync, writeFileSync } from "node:fs";
import { Book } from "../src/engine/book";
import { EngineError, kinds } from "../src/engine/types";
import { accountBalances, ageing, ledger, profitAndLoss } from "../src/engine/reports";
import {
  cashMovement,
  dailySeries,
  duesList,
  openDays,
  seriesUnit,
  settledIn,
  flowTotals,
  itemDefaultCost,
  itemRowTotals,
  overviewReport,
  peopleSummary,
  percentageChange,
  personStatement,
  popularAccounts,
  previewDraft,
  previousPeriod,
} from "../src/engine/daily-reports";
import { dailyRows, sampleBook } from "../src/dev/daily-fixture";
import { describeEntry, kindLabels } from "../src/app/describe";
import { freshDraft, formFromEntry, toDraft } from "../src/app/daily/draft";
import {
  csvCell,
  decimalMoney,
  reminderText,
  statementCsv,
  statementOf,
  statementPrintHtml,
  transactionsCsv,
} from "../src/app/daily/export";
import { filterTransactions, groupedTransactions, transactionIndex } from "../src/app/daily/transactions";
function setup() {
  const b = sampleBook(true),
    cash = b.roleAccount("cash").id,
    bank = [...b.accounts.values()].find(a => a.role === "bank")!.id;
  const income = [...b.accounts.values()].find(a => a.code === 4010)!.id,
    expense = [...b.accounts.values()].find(a => a.code === 5020)!.id;
  const customer = [...b.people.values()].find(p => p.kind === "customer")!.id,
    supplier = [...b.people.values()].find(p => p.kind === "supplier")!.id,
    lender = [...b.people.values()].find(p => p.kind === "lender")!.id;
  return { b, cash, bank, income, expense, customer, supplier, lender };
}
describe("daily entry drafts and exact engine previews", () => {
  it.each([
    ["sale", "cash", 155000, "cash", "income"],
    ["expense", "bank", 155000, "expense", "bank"],
    ["receive", "cash", 155000, "cash", "customer_advance"],
    ["pay", "cash", 155000, "supplier_advance", "cash"],
    ["transfer", "cash", 155000, "bank", "cash"],
    ["owner_in", "cash", 155000, "cash", "capital"],
    ["owner_out", "cash", 155000, "drawings", "cash"],
    ["loan_in", "cash", 155000, "cash", "loan"],
    ["loan_out", "cash", 155000, "loan", "cash"],
  ] as const)(
    "%s builds the engine contract and posts exact paisa",
    (kind, method, amount, debit, credit) => {
      const s = setup(),
        q = {
          ...freshDraft(s.b, kind),
          amount: "1200+350",
          method,
          account: method === "bank" ? s.bank : s.cash,
          category: kind === "sale" ? s.income : s.expense,
          person: kind === "receive" ? s.customer : kind === "pay" ? s.supplier : s.lender,
          to: s.bank,
        };
      if (kind === "loan_out")
        s.b.post({
          id: crypto.randomUUID(),
          kind: "loan_in",
          date: "2026-12-01",
          input: { amount: 500000, person_id: s.lender, money_account_id: s.cash },
        });
      const draft = toDraft(q),
        preview = previewDraft(s.b, draft),
        entry = s.b.post(draft);
      expect(entry.amount).toBe(amount);
      expect(preview.lines).toEqual(s.b.lines.get(entry.id));
      const account = (name: string) =>
        name === "income"
          ? s.income
          : name === "expense"
            ? s.expense
            : name === "bank"
              ? s.bank
              : s.b.roleAccount(name as "cash").id;
      expect(preview.lines.find(l => l.account_id === account(debit))?.debit).toBe(amount);
      expect(preview.lines.find(l => l.account_id === account(credit))?.credit).toBe(amount);
      expect(preview.debit).toBe(preview.credit);
      const roundTrip = toDraft(formFromEntry(s.b, entry));
      expect(roundTrip.input).toEqual(draft.input);
    },
  );
  it("credit sale consumes a customer advance before receivable and previews as of its date", () => {
    const s = setup();
    s.b.post({
      id: crypto.randomUUID(),
      kind: "receive",
      date: "2026-12-01",
      input: { amount: 200000, person_id: s.customer, money_account_id: s.cash },
    });
    const q = {
      ...freshDraft(s.b),
      method: "credit" as const,
      person: s.customer,
      amount: "2500",
      category: s.income,
      account: "",
    };
    const d = toDraft(q),
      preview = previewDraft(s.b, d);
    const entry = s.b.post(d);
    expect(preview.lines).toEqual(s.b.lines.get(entry.id));
    expect(preview.lines.find(l => l.account_id === s.b.roleAccount("customer_advance").id)?.debit).toBe(
      200000,
    );
    expect(preview.lines.find(l => l.account_id === s.b.roleAccount("receivable").id)?.debit).toBe(50000);
    const backdated = { ...d, id: crypto.randomUUID(), date: "2026-11-01" };
    const earlier = previewDraft(s.b, backdated);
    s.b.post(backdated);
    expect(earlier.lines.find(l => l.account_id === s.b.roleAccount("receivable").id)?.debit).toBe(250000);
    expect(earlier.lines).toEqual(s.b.lines.get(backdated.id));
    const edit = { ...d, input: { ...(d.input as object), amount: 300000 } };
    const changed = previewDraft(s.b, edit, true);
    s.b.update(d.id, edit);
    expect(changed.lines).toEqual(s.b.lines.get(d.id));
    expect(changed.entry.amount).toBe(300000);
  });
  it("purchase two rows with 2.5 units and item sale use exact qtyMilli and engine costs", () => {
    const s = setup(),
      items = [...s.b.items.values()];
    const q = {
      ...freshDraft(s.b, "purchase"),
      rows: items.map(i => ({ key: i.id, item: i.id, qty: "2.5", price: "50.50" })),
    };
    // Explicit times: a minute apart, so the sale never sorts before the purchase that stocked it (same-millisecond posts fall back to their random ids).
    const d = { ...toDraft(q), created_at: `${s.b.today}T09:00:00Z` },
      p = previewDraft(s.b, d);
    s.b.post(d);
    expect(p.entry.amount).toBe(25250);
    expect(p.lines).toEqual(s.b.lines.get(d.id));
    expect(p.lines.filter(l => l.qtyMilli).map(l => l.qtyMilli)).toEqual([2500, 2500]);
    expect(itemDefaultCost(s.b, items[0]!.id, s.b.today)).toBe(5050);
    expect(
      itemRowTotals([
        { qtyMilli: 2500, price: 5050 },
        { qtyMilli: 2500, price: 5050 },
      ]),
    ).toEqual({ amounts: [12625, 12625], total: 25250 });
    const sale = {
      ...freshDraft(s.b),
      mode: "items" as const,
      rows: [{ key: "one", item: items[0]!.id, qty: "1.25", price: "100" }],
    };
    const sd = { ...toDraft(sale), created_at: `${s.b.today}T09:01:00Z` },
      sp = previewDraft(s.b, sd);
    s.b.post(sd);
    expect(sp.entry.amount).toBe(12500);
    expect(sp.lines).toEqual(s.b.lines.get(sd.id));
    expect(sp.lines.find(l => l.account_id === s.b.roleAccount("cogs").id)?.debit).toBe(6313);
    expect(() => toDraft({ ...q, rows: [{ ...q.rows[0]!, qty: "2.5001" }] })).toThrow(EngineError);
    expect(() => toDraft({ ...q, rows: [{ ...q.rows[0]!, price: "bad" }] })).toThrow(EngineError);
  });
  it("preview leaves original Book untouched and validates date, account and field failures", () => {
    const s = setup(),
      before = accountBalances(s.b, s.b.today),
      q = { ...freshDraft(s.b), amount: "1550" };
    previewDraft(s.b, toDraft(q));
    expect(accountBalances(s.b, s.b.today)).toEqual(before);
    expect(s.b.entries.size).toBe(0);
    for (const [code, field] of [
      ["date_locked", "date"],
      ["person", "person"],
      ["amount", "amount"],
      ["item", "items"],
      ["account", "category"],
    ])
      expect(new EngineError(code!, "Check").field).toBe(field);
    expect(() => toDraft({ ...q, amount: "bad" })).toThrow("Enter an amount");
    expect(() => previewDraft(s.b, { ...toDraft(q), date: "2099-01-01" })).toThrow(
      "Dates can't be in the future",
    );
  });
});
describe("daily reports, descriptions and exports", () => {
  it.each(kinds)("describeEntry handles %s with its derived amount", kind => {
    const s = setup(),
      e = s.b.post({
        id: crypto.randomUUID(),
        kind: "sale",
        date: s.b.today,
        input: { amount: 5050, income_account_id: s.income, money_account_id: s.cash },
      });
    // The direction comes from the posted cash line (a Rs 50.50 cash receipt), whatever the kind says.
    const entry = { ...e, kind, input: {}, person_ids: [s.customer] };
    const d = describeEntry(s.b, entry);
    expect(d).toEqual({
      title: kindLabels[kind],
      who: "Ahmed Khan",
      sub:
        kind === "transfer"
          ? "Transfer ·  → "
          : kind === "opening"
            ? kindLabels.opening
            : `${kindLabels[kind]} · Credit`,
      flow: "in",
      amount: 5050,
    });
  });
  it("overview KPI values and pending notes equal authoritative report inputs", () => {
    const b = sampleBook(),
      p = { from: "2026-12-01", to: "2026-12-20" },
      r = overviewReport(b, p);
    const rows = profitAndLoss(b, p.from, p.to),
      balances = accountBalances(b, p.to);
    expect(r.income).toBe(rows.filter(r => r.type === "income").reduce((n, r) => n + r.amount, 0));
    expect(r.expenses).toBe(rows.filter(r => r.type === "expense").reduce((n, r) => n + r.amount, 0));
    expect(r.cashTotal).toBe(
      balances.filter(r => r.role === "cash" || r.role === "bank").reduce((n, r) => n + r.balance, 0),
    );
    expect(r.pending).toBe([...b.entries.values()].filter(e => e.date >= p.from).length);
    const series = dailySeries(b, p);
    expect(series.reduce((n, r) => n + r.income, 0)).toBe(r.income);
    expect(series.reduce((n, r) => n + r.expense, 0)).toBe(r.expenses);
    // A quarter is grouped by week (Monday first), a longer range by month; the totals never change.
    const quarter = dailySeries(b, { from: "2026-10-01", to: "2026-12-20" });
    expect(quarter[0]!.date).toBe("2026-09-28");
    expect(quarter.at(-1)!.date).toBe("2026-12-14");
    expect(quarter).toHaveLength(12);
    expect(quarter.reduce((n, r) => n + r.income, 0)).toBe(
      profitAndLoss(b, "2026-10-01", "2026-12-20")
        .filter(r => r.type === "income")
        .reduce((n, r) => n + r.amount, 0),
    );
    expect(dailySeries(b, { from: "2026-07-01", to: "2026-12-20" }).map(r => r.date)).toEqual([
      "2026-07",
      "2026-08",
      "2026-09",
      "2026-10",
      "2026-11",
      "2026-12",
    ]);
    expect([
      seriesUnit({ from: "2026-12-01", to: "2026-12-31" }),
      seriesUnit({ from: "2026-10-01", to: "2026-12-31" }),
      seriesUnit({ from: "2026-01-01", to: "2026-12-31" }),
    ]).toEqual(["day", "week", "month"]);
    expect(overviewReport(sampleBook(true), p).income).toBe(0);
    expect(popularAccounts(b, "income")[0]?.code).toBe(4010);
    expect(percentageChange(112000, 100000)).toBe(12);
    expect(percentageChange(10000, 0)).toBeNull();
    const sale = [...b.entries.values()].find(e => e.kind === "sale" && e.date === p.to)!;
    b.remove(sale.id);
    expect(overviewReport(b, p).pending).toBe(r.pending);
  });
  it("the chart stops at the last real day, whatever end it is asked for", () => {
    const b = sampleBook(),
      dates = (book: Book, from: string, to: string) => dailySeries(book, { from, to }).map(r => r.date);
    expect(b.today).toBe("2026-12-20");
    // An end near by comes first: without the limit this fails at once, and the 9999 below would run for minutes.
    expect(dates(b, "2026-12-15", "2026-12-31")).toEqual([
      "2026-12-15",
      "2026-12-16",
      "2026-12-17",
      "2026-12-18",
      "2026-12-19",
      "2026-12-20",
    ]);
    expect(dates(b, "2027-01-01", "2027-01-31")).toEqual([]);
    const all = { from: "2000-01-01", to: "9999-12-31" },
      series = dailySeries(b, all),
      r = overviewReport(b, all);
    expect(series).toHaveLength(324);
    expect(series.at(-1)!.date).toBe("2026-12");
    expect(series.reduce((n, x) => n + x.income, 0)).toBe(r.income);
    expect(series.reduce((n, x) => n + x.expense, 0)).toBe(r.expenses);
    // A device whose clock is behind still draws the entries that are already in the books.
    const behind = b.fork({}, { today: "2026-12-10" });
    expect(behind.today).toBe("2026-12-10");
    expect(dates(behind, "2026-12-15", "9999-12-31")).toEqual(["2026-12"]);
    expect(dates(behind, "2026-12-18", "2026-12-31")).toEqual(["2026-12-18", "2026-12-19", "2026-12-20"]);
  });
  it("overview age buckets split what customers owe and add up to the receivable total", () => {
    const b = sampleBook(),
      p = { from: "2026-12-01", to: "2026-12-20" },
      r = overviewReport(b, p);
    const aged = ageing(b, "receivable", p.to);
    expect(r.buckets).toEqual({
      d0_30: aged.reduce((n, a) => n + a.d0_30, 0),
      d31_60: aged.reduce((n, a) => n + a.d31_60, 0),
      d61_90: aged.reduce((n, a) => n + a.d61_90, 0),
      d90_plus: aged.reduce((n, a) => n + a.d90_plus, 0),
    });
    expect(r.buckets.d0_30 + r.buckets.d31_60 + r.buckets.d61_90 + r.buckets.d90_plus).toBe(
      aged.reduce((n, a) => n + a.total, 0),
    );
  });
  it("overview dues: who owes, who is owed, for how long, and what was settled", () => {
    const b = sampleBook(),
      p = { from: "2026-12-01", to: "2026-12-20" };
    const supplier = [...b.people.values()].find(x => x.kind === "supplier")!;
    expect(duesList(b, "payable", p.to)).toEqual([{ person: supplier, amount: 700000, days: 18 }]);
    expect(settledIn(b, p)).toEqual({ received: 650000, paid: 0 });
    expect(overviewReport(b, p).pay).toEqual(duesList(b, "payable", p.to));
    // First in, first out: a part payment clears the latest charge first, so the oldest one stays open.
    const e = sampleBook(true),
      cash = e.roleAccount("cash").id,
      income = [...e.accounts.values()].find(a => a.code === 4010)!.id;
    const customer = [...e.people.values()].find(x => x.kind === "customer")!.id;
    let n = 0;
    const post = (kind: "sale" | "receive", input: unknown, date: string) =>
      e.post(
        { id: crypto.randomUUID(), kind, input, date, memo: "" },
        { no: ++n, created_at: `${date}T09:00:00Z` },
      );
    post("sale", { income_account_id: income, person_id: customer, amount: 10000 }, "2026-11-01");
    post("sale", { income_account_id: income, person_id: customer, amount: 20000 }, "2026-12-01");
    expect(openDays(e, "receivable", customer, "2026-12-20", 30000)).toBe(49);
    post("receive", { money_account_id: cash, person_id: customer, amount: 15000 }, "2026-12-10");
    expect(duesList(e, "receivable", "2026-12-20").map(r => [r.amount, r.days])).toEqual([[15000, 19]]);
  });
  it.each([
    ["2026-12-01", "2026-12-31", "2026-11-01", "2026-11-30"],
    ["2026-11-01", "2026-11-30", "2026-10-01", "2026-10-31"],
    ["2026-12-01", "2026-12-20", "2026-11-01", "2026-11-20"],
    ["2027-03-01", "2027-03-31", "2027-02-01", "2027-02-28"],
    ["2027-03-01", "2027-03-30", "2027-02-01", "2027-02-28"],
    ["2026-10-01", "2026-12-31", "2026-07-01", "2026-09-30"],
    ["2026-07-01", "2027-06-30", "2025-07-01", "2026-06-30"],
    ["2026-01-01", "2026-01-31", "2025-12-01", "2025-12-31"],
    ["2026-12-10", "2026-12-16", "2026-12-03", "2026-12-09"],
  ])("calendar aligned previous period %s to %s %s to %s", (from, to, previousFrom, previousTo) =>
    expect(previousPeriod({ from: from!, to: to! })).toEqual({ from: previousFrom, to: previousTo }),
  );
  it("person controls, statement running balances, FY volume and reminder stay exact", () => {
    const b = sampleBook(),
      customer = [...b.people.values()].find(p => p.kind === "customer")!,
      p = { from: "2000-01-01", to: b.today };
    const report = personStatement(b, customer, p),
      engine = ledger(b, null, customer.id, p.from, p.to);
    expect(report.rows.map(({ account_id: _, ...r }) => r)).toEqual(engine);
    expect(report.closing).toBe(450000);
    expect(report.volume).toBe(1100000);
    expect(peopleSummary(b, b.today).rows.find(r => r.person.id === customer.id)?.receivable).toBe(450000);
    expect(reminderText(customer.name, b.organization.name, 450000)).toBe(
      "Assalam o Alaikum Ahmed Khan. Balance with Raza General Store: Rs 4,500 due.",
    );
    const statement = statementOf(b, b, customer);
    expect(statementCsv(statement)).toContain("4500.00");
    const html = statementPrintHtml(b, { ...customer, name: '<img onerror="oops">' }, statement);
    expect(html).toContain("&lt;img");
    expect(html).not.toContain("<img onerror=");
    expect(html).toContain("owes Rs 4,500");
    const lender = [...b.people.values()].find(p => p.kind === "lender")!;
    b.post({
      id: crypto.randomUUID(),
      kind: "loan_in",
      date: b.today,
      input: { amount: 500000, person_id: lender.id, money_account_id: b.roleAccount("cash").id },
    });
    expect(personStatement(b, lender, p).volume).toBe(500000);
  });
  it("transaction filters cover type groups, all search fields, deleted visibility and day totals", () => {
    const b = sampleBook(),
      index = transactionIndex(b),
      p = { from: "2000-01-01", to: "9999-12-31" };
    for (const q of ["Counter sale", "15", "Ahmed", "1550", "Sale", "Meezan"])
      expect(filterTransactions(index, q, "all", p).length, q).toBeGreaterThan(0);
    expect(filterTransactions(index, "no match", "all", p)).toHaveLength(0);
    expect(
      filterTransactions(index, "", "payment", p).every(r => ["receive", "pay"].includes(r.entry.kind)),
    ).toBe(true);
    const entry = [...b.entries.values()].find(e => e.kind === "sale" && !e.person_id)!;
    b.remove(entry.id);
    const changed = transactionIndex(b);
    expect(filterTransactions(changed, "", "all", p).some(r => r.entry.id === entry.id)).toBe(false);
    expect(filterTransactions(changed, "", "all", p, true).some(r => r.entry.id === entry.id)).toBe(true);
    for (const group of groupedTransactions(b, [...b.entries.values()]))
      expect({ incoming: group.incoming, outgoing: group.outgoing }).toEqual(flowTotals(b, group.entries));
  });
  it("CSV uses BOM, one row per line, exact decimals and prototype formula/quote escaping", () => {
    expect(csvCell("=SUM(1)")).toBe('"\'=SUM(1)"');
    expect(csvCell('A "quote"')).toBe('"A ""quote"""');
    for (const first of ["+", "-", "@", "\t", "\r"]) expect(csvCell(`${first}test`)).toContain(`'${first}`);
    expect(csvCell("-500.00")).toBe("-500.00");
    expect(csvCell("50.50")).toBe("50.50");
    expect(csvCell("-1+1")).toBe('"\'-1+1"');
    expect(decimalMoney(5050)).toBe("50.50");
    expect(decimalMoney(-1)).toBe("-0.01");
    expect(() => decimalMoney(1.5)).toThrow();
    const b = sampleBook(),
      exported = transactionsCsv(b, [...b.entries.values()]);
    expect(exported.startsWith("\ufeff")).toBe(true);
    expect(exported.split("\r\n")).toHaveLength([...b.lines.values()].flat().length + 1);
  });
  it("10,000 fixture entries filter below 100 ms per search", () => {
    const b = new Book(dailyRows(), { today: "2026-12-20" }),
      cash = b.roleAccount("cash").id,
      income = [...b.accounts.values()].find(a => a.code === 4010)!.id;
    for (let n = 1; n <= 10000; n++)
      b.post(
        {
          id: crypto.randomUUID(),
          kind: "sale",
          date: "2026-12-20",
          memo: `Counter ${n}`,
          input: { amount: 5050 + n, income_account_id: income, money_account_id: cash },
        },
        { no: n, created_at: "2026-12-20T00:00:00Z" },
      );
    const start = performance.now(),
      index = transactionIndex(b),
      indexMs = performance.now() - start;
    const results = ["c", "co", "cou", "coun", "counter", "counter 999", "50.50", "sales", "missing"].map(
      q => {
        const t = performance.now(),
          rows = filterTransactions(index, q, "all", { from: "2026-12-01", to: "2026-12-20" });
        return { q, milliseconds: performance.now() - t, count: rows.length };
      },
    );
    mkdirSync(".artifacts", { recursive: true });
    writeFileSync(
      ".artifacts/06-transactions-performance.json",
      JSON.stringify({ entries: 10000, indexMs, results }, null, 2),
    );
    console.info(
      `Daily transactions 10k index ${indexMs.toFixed(2)} ms; filter max ${Math.max(...results.map(r => r.milliseconds)).toFixed(2)} ms`,
    );
    for (const r of results) expect(r.milliseconds).toBeLessThan(100);
  });
});
describe("cash movement (audit F-002)", () => {
  it("counts only money that reached or left cash and bank", () => {
    const { b, cash, bank, income, customer: person } = setup();
    const credit = b.post({
      id: crypto.randomUUID(),
      kind: "sale",
      date: "2026-12-20",
      input: { amount: 100000, income_account_id: income, person_id: person },
    });
    const paid = b.post({
      id: crypto.randomUUID(),
      kind: "sale",
      date: "2026-12-20",
      input: { amount: 20000, income_account_id: income, money_account_id: cash },
    });
    const moved = b.post({
      id: crypto.randomUUID(),
      kind: "transfer",
      date: "2026-12-20",
      input: { amount: 5000, from_account_id: cash, to_account_id: bank },
    });
    const journal = b.post({
      id: crypto.randomUUID(),
      kind: "journal",
      date: "2026-12-20",
      input: {
        lines: [
          { account_id: b.roleAccount("drawings").id, debit: 10000, credit: 0 },
          { account_id: cash, debit: 0, credit: 10000 },
        ],
      },
    });
    expect(cashMovement(b, credit)).toBe(0);
    expect(cashMovement(b, paid)).toBe(20000);
    expect(cashMovement(b, moved)).toBe(0);
    expect(cashMovement(b, journal)).toBe(-10000);
    expect(flowTotals(b, [credit, paid, moved, journal])).toEqual({ incoming: 20000, outgoing: 10000 });
    expect(describeEntry(b, credit).flow).toBe("none");
  });
});
describe("return cost and stock rules in the app engine (audit F-001, mirrors the database)", () => {
  it("a full return of a sale restores profit and stock value exactly; selling beyond stock is refused", () => {
    const { b, cash } = setup();
    const rice = [...b.items.values()].find(i => i.name === "Basmati rice")!.id;
    const value = () => b.stock(rice).value,
      qty = () => b.stock(rice).qtyMilli;
    b.post({
      id: crypto.randomUUID(),
      created_at: "2026-12-20T01:00:00Z",
      kind: "purchase",
      date: "2026-12-20",
      input: { money_account_id: cash, items: [{ item_id: rice, qtyMilli: 1000, unit_cost: 10000 }] },
    });
    b.post({
      id: crypto.randomUUID(),
      created_at: "2026-12-20T02:00:00Z",
      kind: "purchase",
      date: "2026-12-20",
      input: { money_account_id: cash, items: [{ item_id: rice, qtyMilli: 1000, unit_cost: 30000 }] },
    });
    const v0 = value(),
      q0 = qty(),
      p0 = profitAndLoss(b, "2026-01-01", "2026-12-31").reduce(
        (n, r) => n + (r.type === "income" ? r.amount : -r.amount),
        0,
      );
    const sale = b.post({
      id: crypto.randomUUID(),
      created_at: "2026-12-20T03:00:00Z",
      kind: "sale",
      date: "2026-12-20",
      input: { money_account_id: cash, items: [{ item_id: rice, qtyMilli: 2000, unit_price: 50000 }] },
    });
    const back = b.post({
      id: crypto.randomUUID(),
      created_at: "2026-12-20T04:00:00Z",
      kind: "sale_return",
      date: "2026-12-20",
      input: {
        money_account_id: cash,
        sale_id: sale.id,
        items: [{ item_id: rice, qtyMilli: 2000, unit_price: 50000 }],
      },
    });
    expect(value()).toBe(v0);
    expect(qty()).toBe(q0);
    expect(
      profitAndLoss(b, "2026-01-01", "2026-12-31").reduce(
        (n, r) => n + (r.type === "income" ? r.amount : -r.amount),
        0,
      ),
    ).toBe(p0);
    expect(() =>
      b.post({
        id: crypto.randomUUID(),
        created_at: "2026-12-20T05:00:00Z",
        kind: "sale_return",
        date: "2026-12-20",
        input: {
          money_account_id: cash,
          sale_id: sale.id,
          items: [{ item_id: rice, qtyMilli: 1000, unit_price: 50000 }],
        },
      }),
    ).toThrow(/Only 0 left to return from sale #/);
    expect(() =>
      b.post({
        id: crypto.randomUUID(),
        created_at: "2026-12-20T06:00:00Z",
        kind: "sale",
        date: "2026-12-20",
        input: { money_account_id: cash, items: [{ item_id: rice, qtyMilli: q0 + 1000, unit_price: 50000 }] },
      }),
    ).toThrow(/Not enough Basmati rice in stock/);
    expect(() => b.remove(sale.id)).toThrow(/has returns. Delete them first/);
    expect(back.kind).toBe("sale_return");
  });
});

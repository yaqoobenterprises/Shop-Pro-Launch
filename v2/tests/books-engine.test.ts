import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { accountBalances, ledger, profitAndLoss, stockOnHand, stockCard } from "../src/engine/reports";
import {
  inventoryReport,
  adjustmentPreview,
  stockCardReport,
  duesReport,
  loansReport,
  journalTotals,
  ledgerReport,
  accountsReport,
  profitReport,
  balanceSheetReport,
  roundedUnitCost,
} from "../src/engine/books-reports";
import { booksSampleBook } from "../src/dev/books-fixture";
import { sampleBook, bookPage } from "../src/dev/daily-fixture";
import { fixture, rpc, uid, type Fixture } from "./fixture";
import { businessBackup, backupName } from "../src/app/books/backup";
import type { LocalState } from "../src/data/types";
it("item stock value and stock card running rows match engine reports exactly", () => {
  const b = booksSampleBook(),
    r = inventoryReport(b, b.today);
  expect(r.value).toBe(stockOnHand(b, b.today).reduce((n, s) => n + s.value, 0));
  expect(r.count).toBe(2);
  expect(r.out).toBe(0);
  const id = [...b.items.keys()][0]!;
  const rows = stockCardReport(b, id, "2026-09-01", b.today);
  expect(rows.map(({ id: _, qtyMilli: _q, runningQtyMilli: _r, ...row }) => row)).toEqual(
    stockCard(b, id, "2026-09-01", b.today),
  );
  expect(roundedUnitCost("12000.4999999999999999")).toBe(12000);
  expect(roundedUnitCost("12000.5000000000000000")).toBe(12001);
});
it("+2.5 at Rs 120 adds exactly 30000 paisa; negative adjustment errors without mutating history", () => {
  const b = sampleBook(true),
    id = [...b.items.keys()][0]!;
  const d = {
    id: crypto.randomUUID(),
    created_at: "2026-12-20T12:00:00Z",
    kind: "stock_adjust" as const,
    date: b.today,
    input: { item_id: id, qtyMilli: 2500, unit_cost: 12000 },
  };
  const r = adjustmentPreview(b, d);
  expect(r.value).toBe(30000);
  expect(r.qtyMilli).toBe(2500);
  expect(b.entries.size).toBe(0);
  const entry = b.post(d);
  expect(b.lines.get(entry.id)).toEqual(r.lines);
  expect(() =>
    adjustmentPreview(b, { ...d, id: crypto.randomUUID(), input: { item_id: id, qtyMilli: -3000 } }),
  ).toThrow(/in stock/);
  expect(inventoryReport(b, b.today).rows.find(i => i.item_id === id)?.value).toBe(30000);
});
it("ageing boundaries 30/31 and 90/91 days and totals equal the control account", () => {
  const b = booksSampleBook(),
    r = duesReport(b, true, b.today);
  expect(r.rows.find(p => p.name === "Farhan Akhtar")).toMatchObject({ d0_30: 120000, days: 30 });
  expect(r.rows.find(p => p.name === "Sana Malik")).toMatchObject({ d31_60: 275000, days: 31 });
  expect(r.rows.find(p => p.name === "Usman Ali")).toMatchObject({ d61_90: 350000, days: 90 });
  expect(r.rows.find(p => p.name === "Nadeem Ahmed")).toMatchObject({ d90_plus: 850000, days: 91 });
  expect(r.total).toBe(accountBalances(b, b.today).find(a => a.role === "receivable")!.balance);
  expect(r.rows.map(p => p.total)).toEqual(r.rows.map(p => p.total).sort((a, b) => b - a));
});
it("journal balance rule and exact three-line posting; a control account needs a person", () => {
  const b = sampleBook(true),
    cash = b.roleAccount("cash").id,
    expense = [...b.accounts.values()].filter(a => a.type === "expense" && !a.role);
  const lines = [
    { account_id: expense[0]!.id, debit: 500000, credit: 0 },
    { account_id: expense[1]!.id, debit: 150000, credit: 0 },
    { account_id: cash, debit: 0, credit: 650000 },
  ];
  expect(journalTotals(lines)).toEqual({ debit: 650000, credit: 650000, difference: 0, balanced: true });
  expect(journalTotals(lines.slice(0, 2)).balanced).toBe(false);
  expect(journalTotals([{ debit: 1, credit: 1 }]).balanced).toBe(false);
  const e = b.post({ id: crypto.randomUUID(), kind: "journal", date: b.today, input: { lines } });
  expect(b.lines.get(e.id)?.map(l => [l.debit, l.credit])).toEqual([
    [500000, 0],
    [150000, 0],
    [0, 650000],
  ]);
  expect(() =>
    b.post({
      id: crypto.randomUUID(),
      kind: "journal",
      date: b.today,
      input: {
        lines: [
          { account_id: b.roleAccount("receivable").id, debit: 100, credit: 0 },
          { account_id: cash, debit: 0, credit: 100 },
        ],
      },
    }),
  ).toThrow("Choose a customer");
  b.update(e.id, { memo: "Corrected", input: { lines } });
  b.remove(e.id);
  expect(b.lines.get(e.id)).toEqual([]);
  b.restore(e.id);
  expect(b.lines.get(e.id)?.[0]?.debit).toBe(500000);
});
it.each(["cash", "payable"] as const)(
  "%s opening + debits - credits reconciles and running balances equal ledger",
  role => {
    const b = booksSampleBook(),
      account = b.roleAccount(role),
      from = "2026-12-01",
      r = ledgerReport(b, account.id, null, from, b.today);
    const sign = account.normal === "dr" ? 1 : -1;
    expect(r.opening * sign + r.debit - r.credit).toBe(r.closing * sign);
    expect(r.rows.map(({ id: _, ...r }) => r)).toEqual(ledger(b, account.id, null, from, b.today));
  },
);
it("account subtotals, P&L and five dated balance sheets reconcile before/after close/reopen", () => {
  const b = booksSampleBook();
  for (const to of ["2026-09-21", "2026-10-31", "2026-11-30", "2026-12-01", "2026-12-20"])
    expect(balanceSheetReport(b, to).difference).toBe(0);
  const p = profitReport(b, "2026-09-01", b.today),
    raw = profitAndLoss(b, "2026-09-01", b.today);
  expect(p.income).toBe(raw.filter(r => r.type === "income").reduce((n, r) => n + r.amount, 0));
  expect(p.expense).toBe(raw.filter(r => r.type === "expense").reduce((n, r) => n + r.amount, 0));
  const equity = accountsReport(b, b.today).find(g => g.type === "equity")!;
  expect(equity.total).toBe(
    equity.rows.reduce((n, r) => n + (r.account.normal === "dr" ? -r.balance : r.balance), 0),
  );
  b.close("2026-12-19", crypto.randomUUID());
  expect(balanceSheetReport(b, b.today).difference).toBe(0);
  b.reopen();
  expect(balanceSheetReport(b, b.today).difference).toBe(0);
  const cash = b.roleAccount("cash"),
    line = [...b.lines.values()].flat().find(l => l.account_id === cash.id)!;
  const broken = b.fork();
  broken.indexes.put(b.entries.get(line.entry_id)!, { ...line, debit: line.debit + 1 });
  expect(balanceSheetReport(broken, b.today).difference).not.toBe(0);
});
it("backup contains only tenant-scoped synced rows, never pending/outbox metadata", () => {
  const b = booksSampleBook(),
    page = bookPage(b),
    other = "99999999-9999-4999-8999-999999999999";
  const state = {
    meta: { orgId: b.organization.id, userId: "private", deviceId: "private" },
    organizations: [b.organization],
    accounts: [...page.accounts, { ...page.accounts[0]!, org_id: other }],
    people: page.people,
    items: page.items,
    entries: [
      ...page.entries.map(server => ({ id: server.id, server })),
      { id: "pending", pending: { input: { secret: "draft" } } },
    ],
    outbox: [{ args: { credential: "never" } }],
  } as unknown as LocalState;
  const backup = businessBackup(state),
    json = JSON.stringify(backup);
  expect(backup.accounts.every(a => a.org_id === b.organization.id)).toBe(true);
  expect(backup.entries).toHaveLength(page.entries.length);
  for (const forbidden of ["private", "credential", "draft", "outbox", "post_request"])
    expect(json).not.toContain(forbidden);
  expect(backupName("Raza Store", "2026-12-20")).toBe("shop-pro-raza-store-2026-12-20.json");
});
describe("item notes and account master RPCs", () => {
  let f: Fixture;
  beforeAll(async () => {
    f = await fixture();
  });
  afterAll(async () => {
    await f?.db.close();
  });
  it("item note saves and replays idempotently, validates length and tenant membership", async () => {
    const p = { id: f.item, note: "Keep dry", op_id: uid() };
    expect(await rpc(f.db, "save_item", f.org, p)).toMatchObject({ note: "Keep dry" });
    expect(await rpc(f.db, "save_item", f.org, p)).toMatchObject({ note: "Keep dry" });
    await expect(rpc(f.db, "save_item", f.org, { id: f.item, note: "x".repeat(201) })).rejects.toThrow();
    await expect(
      rpc(f.db, "save_item", f.orgB, { id: f.foreignItem, note: "Wrong tenant" }),
    ).rejects.toThrow();
  });
  it("bank code is server-assigned; rename/archive preserve identity; system accounts cannot archive", async () => {
    const id = uid(),
      row = await rpc(f.db, "save_account", f.org, { id, name: "New bank", bank: true });
    expect(row.id).toBe(id);
    expect(row.code).toBeGreaterThan(0);
    expect(await rpc(f.db, "save_account", f.org, { id, name: "Renamed bank" })).toMatchObject({
      id,
      code: row.code,
      name: "Renamed bank",
    });
    expect((await rpc(f.db, "save_account", f.org, { id, archived: true })).archived_at).toBeTruthy();
    expect((await rpc(f.db, "save_account", f.org, { id, archived: false })).archived_at).toBeNull();
    await expect(rpc(f.db, "save_account", f.org, { id: f.byRole.cash, archived: true })).rejects.toThrow(
      "This account cannot be archived",
    );
  });
});

it("loans: borrowed, repaid and still owed per lender, in exact paisa, up to the chosen date", () => {
  const b = sampleBook(true),
    cash = b.roleAccount("cash").id,
    lender = [...b.people.values()].find(p => p.kind === "lender")!;
  const post = (kind: "loan_in" | "loan_out", date: string, amount: number) =>
    b.post({
      id: crypto.randomUUID(),
      kind,
      date,
      input: { amount, money_account_id: cash, person_id: lender.id },
    });
  post("loan_in", "2026-08-29", 20000000);
  post("loan_out", "2026-10-01", 12000000);
  post("loan_in", "2026-11-05", 1500050);
  expect(loansReport(b, b.today)).toEqual({
    owed: 9500050,
    lenders: 1,
    rows: [
      {
        id: lender.id,
        name: lender.name,
        borrowed: 21500050,
        repaid: 12000000,
        owed: 9500050,
        since: "2026-08-29",
      },
    ],
  });
  // Before the second loan only the first one and its repayment count.
  expect(loansReport(b, "2026-10-31").rows[0]).toMatchObject({
    borrowed: 20000000,
    repaid: 12000000,
    owed: 8000000,
  });
  // The total matches the Loans control account.
  expect(loansReport(b, b.today).owed).toBe(
    accountBalances(b, b.today).find(a => a.role === "loan")!.balance,
  );
  // Fully repaid lenders stay listed but are not counted as owed to.
  post("loan_out", "2026-12-01", 9500050);
  expect(loansReport(b, b.today)).toMatchObject({ owed: 0, lenders: 0 });
});

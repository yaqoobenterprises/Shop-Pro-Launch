import { Book } from "./book";
import type { Draft, Entry, Line, Person } from "./types";
import { accountBalances, ageing, ledger, personBalances, profitAndLoss } from "./reports";
import { averageValue, round, safe, valueAt } from "./math";
import { compare } from "./indexes";
import { object } from "./validation";

export type Period = { from: string; to: string };
const sum = (values: number[]) => safe(values.reduce((s, n) => s + BigInt(n), 0n));
const iso = (d: Date) => d.toISOString().slice(0, 10);
/** The period to compare with. A period that starts on the 1st (this month, a full month, a quarter, a year)
 *  is compared with the same days of the months before it: 1 to 20 Dec with 1 to 20 Nov, all of Nov with all
 *  of Oct. Any other range is compared with the same number of days just before it. */
export function previousPeriod(p: Period): Period {
  const [fy, fm, fd] = p.from.split("-").map(Number) as [number, number, number];
  const [ty, tm, td] = p.to.split("-").map(Number) as [number, number, number];
  const monthEnd = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (fd === 1) {
    const span = ty * 12 + tm - (fy * 12 + fm) + 1;
    const from = new Date(Date.UTC(fy, fm - 1 - span, 1));
    const toMonth = new Date(Date.UTC(ty, tm - 1 - span, 1)),
      y = toMonth.getUTCFullYear(),
      m = toMonth.getUTCMonth() + 1;
    const day = td === monthEnd(ty, tm) ? monthEnd(y, m) : Math.min(td, monthEnd(y, m));
    return { from: iso(from), to: iso(new Date(Date.UTC(y, m - 1, day))) };
  }
  const length = Date.parse(p.to) - Date.parse(p.from) + 86400000;
  return {
    from: iso(new Date(Date.parse(p.from) - length)),
    to: iso(new Date(Date.parse(p.from) - 86400000)),
  };
}
export function profitSummary(book: Book, p: Period) {
  const rows = profitAndLoss(book, p.from, p.to);
  const income = sum(rows.filter(r => r.type === "income").map(r => r.amount));
  const expenses = sum(rows.filter(r => r.type === "expense").map(r => r.amount));
  return { income, expenses, net: sum([income, -expenses]), rows };
}
export function pendingCount(book: Book, p: Period) {
  return [...book.entries.values()].filter(e => e.pending && e.date >= p.from && e.date <= p.to).length;
}
/** Net money into cash and bank accounts from one entry, in paisa: debits minus credits on
    cash-in-hand and bank lines. A credit sale or bill is 0 (nobody paid yet); a transfer between
    cash and bank is 0 (the money only moved); a journal that pays cash is negative. */
export function cashMovement(book: Book, e: Entry): number {
  if (e.deleted_at) return 0;
  return sum(
    (book.lines.get(e.id) ?? [])
      .filter(l => {
        const role = book.accounts.get(l.account_id)?.role;
        return role === "cash" || role === "bank";
      })
      .map(l => l.debit - l.credit),
  );
}
/** "in" when money came into cash or bank, "out" when it left, "none" when no money moved. */
export function entryFlow(book: Book, e: Entry): "in" | "out" | "none" {
  const net = cashMovement(book, e);
  return net > 0 ? "in" : net < 0 ? "out" : "none";
}
/** Money in and out of cash and bank for a list of entries: actual cash movement, never promises to pay. */
export function flowTotals(book: Book, entries: Entry[]) {
  const nets = entries.map(e => cashMovement(book, e));
  return { incoming: sum(nets.filter(n => n > 0)), outgoing: sum(nets.filter(n => n < 0).map(n => -n)) };
}
export function peopleSummary(book: Book, to: string) {
  const balances = personBalances(book, to);
  const rows = [...book.people.values()]
    .map(person => {
      const role = (name: string) =>
        sum(
          balances
            .filter(r => r.person_id === person.id && book.accounts.get(r.account_id)?.role === name)
            .map(r => r.balance),
        );
      const receivable = role("receivable"),
        payable = role("payable"),
        loan = role("loan");
      const customerAdvance = role("customer_advance"),
        supplierAdvance = role("supplier_advance");
      return {
        person,
        receivable,
        payable,
        loan,
        customerAdvance,
        supplierAdvance,
        advance: sum([customerAdvance, supplierAdvance]),
        balance: sum([receivable, supplierAdvance, -payable, -customerAdvance, -loan]),
      };
    })
    .sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance) || a.person.name.localeCompare(b.person.name));
  return {
    rows,
    receivable: sum(rows.map(r => r.receivable)),
    payable: sum(rows.map(r => sum([r.payable, r.loan]))),
    net: sum(rows.map(r => r.balance)),
  };
}
/** How the chart groups a period: by day up to a month, by week (Monday first) up to four months, then by month. */
export function seriesUnit(p: Period): "day" | "week" | "month" {
  const days = (Date.parse(p.to) - Date.parse(p.from)) / 86400000 + 1;
  return days <= 31 ? "day" : days <= 120 ? "week" : "month";
}
const monday = (d: string) => {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
  return iso(t);
};
/** The last day a chart can have anything on: today, or the last entry when that is later (a device whose clock is behind). */
function lastRealDay(book: Book) {
  let last = book.today;
  for (const lines of book.lines.values()) for (const l of lines) if (l.date > last) last = l.date;
  return last;
}
/** The chart stops at the last real day, whatever end it is asked for: "All dates" ends in 9999, and walking there freezes the app. */
export function dailySeries(book: Book, p: Period) {
  const unit = seriesUnit(p),
    last = lastRealDay(book),
    end = p.to < last ? p.to : last;
  const keyOf = (d: string) => (unit === "month" ? d.slice(0, 7) : unit === "week" ? monday(d) : d);
  const buckets = new Map<string, { income: number[]; expenses: number[] }>();
  for (let d = new Date(p.from); iso(d) <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    const key = keyOf(iso(d));
    if (!buckets.has(key)) buckets.set(key, { income: [], expenses: [] });
  }
  for (const lines of book.lines.values())
    for (const l of lines) {
      if (l.date < p.from || l.date > p.to || book.entries.get(l.entry_id)?.kind === "close") continue;
      const a = book.accounts.get(l.account_id)!;
      const bucket = buckets.get(keyOf(l.date))!;
      if (a.type === "income") bucket.income.push(sum([l.credit, -l.debit]));
      if (a.type === "expense") bucket.expenses.push(sum([l.debit, -l.credit]));
    }
  return [...buckets].map(([date, b]) => {
    const income = sum(b.income),
      expense = sum(b.expenses);
    return { date, income, expense, net: sum([income, -expense]) };
  });
}
/** Days since the oldest charge still unpaid for one person: what they owe is matched to their
    latest charges first, so the remainder belongs to the oldest one (first in, first out). */
export function openDays(
  book: Book,
  role: "receivable" | "payable",
  personId: string,
  to: string,
  balance: number,
) {
  const charge = (l: { debit: number; credit: number }) => (role === "receivable" ? l.debit : l.credit);
  const charges = book.indexes
    .rows(`p:${book.roleAccount(role).id}:${personId}`)
    .filter(l => l.date <= to && charge(l) > 0)
    .reverse();
  let left = BigInt(balance),
    oldest = to;
  for (const l of charges) {
    if (left <= 0n) break;
    oldest = l.date;
    left -= BigInt(charge(l));
  }
  return Math.max(0, Math.floor((Date.parse(to) - Date.parse(oldest)) / 86400000));
}
/** Everyone with an open balance on receivables or payables, oldest first, with how long it has been open. */
export function duesList(book: Book, role: "receivable" | "payable", to: string) {
  return ageing(book, role, to)
    .filter(r => r.total > 0)
    .map(r => ({
      person: book.people.get(r.person_id)!,
      amount: r.total,
      days: openDays(book, role, r.person_id, to, r.total),
    }))
    .sort((a, b) => b.days - a.days || b.amount - a.amount);
}
/** Money customers paid you and you paid suppliers in a period: payments only, never sales or bills. */
export function settledIn(book: Book, p: Period) {
  const of = (kind: "receive" | "pay") =>
    sum(
      [...book.entries.values()]
        .filter(e => !e.deleted_at && e.kind === kind && e.date >= p.from && e.date <= p.to)
        .map(e => e.amount),
    );
  return { received: of("receive"), paid: of("pay") };
}
export function overviewReport(book: Book, p: Period) {
  const current = profitSummary(book, p),
    previous = previousPeriod(p),
    was = profitSummary(book, previous);
  const cash = accountBalances(book, p.to).filter(r => r.role === "cash" || r.role === "bank");
  const cashWas = sum(
    accountBalances(book, previous.to)
      .filter(r => r.role === "cash" || r.role === "bank")
      .map(r => r.balance),
  );
  const people = peopleSummary(book, p.to);
  const aged = ageing(book, "receivable", p.to);
  // What customers owe, split by how old it is: the same buckets as the Receivables page.
  const buckets = {
    d0_30: sum(aged.map(r => r.d0_30)),
    d31_60: sum(aged.map(r => r.d31_60)),
    d61_90: sum(aged.map(r => r.d61_90)),
    d90_plus: sum(aged.map(r => r.d90_plus)),
  };
  const payAged = ageing(book, "payable", p.to);
  const payBuckets = {
    d0_30: sum(payAged.map(r => r.d0_30)),
    d31_60: sum(payAged.map(r => r.d31_60)),
    d61_90: sum(payAged.map(r => r.d61_90)),
    d90_plus: sum(payAged.map(r => r.d90_plus)),
  };
  const late = aged.flatMap(r => {
    const amount = sum([r.d31_60, r.d61_90, r.d90_plus]);
    if (!amount) return [];
    return [
      {
        person: book.people.get(r.person_id)!,
        amount,
        days: openDays(book, "receivable", r.person_id, p.to, r.total),
      },
    ];
  });
  return {
    ...current,
    previous,
    was,
    cash,
    cashTotal: sum(cash.map(r => r.balance)),
    cashWas,
    people,
    late,
    buckets,
    payBuckets,
    collect: duesList(book, "receivable", p.to),
    pay: duesList(book, "payable", p.to),
    settled: settledIn(book, p),
    unit: seriesUnit(p),
    series: dailySeries(book, p),
    pending: pendingCount(book, p),
    balancePending: pendingCount(book, { from: "2000-01-01", to: p.to }),
  };
}
/** A copied Book runs the exact post/update path, including position and date-sensitive costing. */
export function previewDraft(book: Book, draft: Draft, editing = false) {
  const copy = book.fork();
  const entry = editing ? copy.update(draft.id, draft) : copy.post(draft);
  const lines = copy.lines.get(entry.id) ?? [];
  return { entry, lines, debit: sum(lines.map(l => l.debit)), credit: sum(lines.map(l => l.credit)) };
}
/** A row bought for one price (12 for Rs 1,000) is worth that amount; any other row is quantity times price. */
export function itemRowTotals(rows: { qtyMilli: number; price: number; amount?: number }[]) {
  const amounts = rows.map(r => r.amount ?? valueAt(r.qtyMilli, r.price));
  return { amounts, total: sum(amounts) };
}
const settles = { receive: ["receivable", 1], pay: ["payable", -1], loan_out: ["loan", -1] } as const;
/** What a payment of this kind can clear for a person on a date, in paisa. Later entries count too: a sale
 *  that was paid on the 10th is not still due for a payment dated the 5th. An edited payment leaves itself out. */
export function paymentDue(book: Book, kind: string, person: string, date: string, editing?: string): number {
  if (!(kind in settles) || !book.people.has(person)) return 0;
  const [role, sign] = settles[kind as keyof typeof settles],
    own = editing ? book.entries.get(editing) : undefined;
  let from = book;
  if (own && !own.deleted_at) {
    try {
      from = book.fork();
      from.remove(own.id);
    } catch {
      from = book;
    }
  }
  const account = book.roleAccount(role).id,
    at = {
      date,
      no: own?.no ?? null,
      created_at: own?.created_at ?? "9999-12-31T23:59:59Z",
      id: own?.id ?? "\uffff",
    } as Entry;
  return Math.max(
    0,
    Math.min(sign * from.balance(account, person, at), sign * from.balance(account, person)),
  );
}
/** The lowest cash in hand at the end of any day from `date` on, and that day. `except` leaves an edited entry out. */
export function lowestCash(book: Book, date: string, except?: string): { low: number; on: string } {
  let balance = 0,
    day = date,
    low = Infinity,
    on = date;
  const close = () => {
    if (balance < low) {
      low = balance;
      on = day;
    }
  };
  for (const l of book.indexes.rows(`a:${book.roleAccount("cash").id}`)) {
    if (l.entry_id === except) continue;
    if (l.date > day) {
      close();
      day = l.date;
    }
    balance += l.debit - l.credit;
  }
  close();
  return { low, on };
}
/** Set when an entry takes cash in hand from zero or more to below zero: the cash before it, what it takes, and what is left. */
export function cashShort(
  book: Book,
  draft: Draft,
  editing = false,
): { before: number; out: number; after: number; on: string } | null {
  const cash = book.roleAccount("cash").id,
    taken = (lines: Line[] = []) =>
      lines.reduce((n, l) => n + (l.account_id === cash ? l.credit - l.debit : 0), 0);
  const out = taken(previewDraft(book, draft, editing).lines);
  if (out <= 0) return null;
  const { low, on } = lowestCash(book, draft.date, editing ? draft.id : undefined),
    saved = editing ? Math.max(0, taken(book.lines.get(draft.id))) : 0;
  return low - out < 0 && low - saved >= 0 ? { before: low, out, after: low - out, on } : null;
}
/** Goods taken back without their sale: the refund, and the cost they go back into stock at, which is an estimate.
 *  Null for a return of a known sale, a refund by amount, and an edit that leaves the goods as they were. */
export function returnEstimate(
  book: Book,
  draft: Draft,
  editing = false,
): { refund: number; cost: number; rows: { item: string; qtyMilli: number; cost: number }[] } | null {
  const i = object(draft.input);
  if (draft.kind !== "sale_return" || i.sale_id || !Array.isArray(i.items) || !i.items.length) return null;
  if (editing && JSON.stringify(object(book.entries.get(draft.id)?.input).items) === JSON.stringify(i.items))
    return null;
  const { entry, lines } = previewDraft(book, draft, editing);
  const rows = lines.flatMap(l =>
    l.item_id && l.qtyMilli ? [{ item: l.item_id, qtyMilli: l.qtyMilli, cost: l.debit }] : [],
  );
  return { refund: entry.amount, cost: sum(rows.map(r => r.cost)), rows };
}
export function itemDefaultCost(book: Book, item: string, date: string) {
  const before = { date, no: null, created_at: "9999-12-31T23:59:59Z", id: "\uffff" } as Entry;
  return averageValue(book.stock(item, before), 1000);
}
export function popularAccounts(book: Book, type: "income" | "expense") {
  const counts = new Map<string, number>();
  for (const e of [...book.entries.values()].sort(compare).slice(-500))
    if (!e.deleted_at) {
      const i = object(e.input),
        id = i[type === "income" ? "income_account_id" : "expense_account_id"];
      if (typeof id === "string") counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  return [...book.accounts.values()]
    .filter(a => a.type === type && !a.archived_at && !a.role)
    .sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0) || a.code - b.code);
}
export function personStatement(book: Book, person: Person, p: Period) {
  const rows = ledger(book, null, person.id, p.from, p.to);
  const lines = [...book.lines.values()]
    .flat()
    .filter(
      l =>
        l.person_id === person.id &&
        !!book.accounts.get(l.account_id)?.control &&
        l.date >= p.from &&
        l.date <= p.to,
    )
    .sort((a, b) => compare(book.entries.get(a.entry_id)!, book.entries.get(b.entry_id)!) || a.id - b.id);
  const fy =
    Number(book.today.slice(0, 4)) -
    (Number(book.today.slice(5, 7)) < book.organization.fy_start_month ? 1 : 0);
  const fyStart = `${fy}-${String(book.organization.fy_start_month).padStart(2, "0")}-01`;
  const volume = sum(
    [...book.entries.values()]
      .filter(
        e =>
          !e.deleted_at &&
          e.person_ids.includes(person.id) &&
          e.date >= fyStart &&
          e.date <= book.today &&
          (person.kind === "customer"
            ? e.kind === "sale"
            : person.kind === "supplier"
              ? ["purchase", "expense"].includes(e.kind)
              : e.kind === "loan_in") &&
          (person.kind === "lender" || !object(e.input).money_account_id),
      )
      .map(e => e.amount),
  );
  return {
    rows: rows.map((r, i) => ({ ...r, account_id: i ? lines[i - 1]!.account_id : null })),
    closing: rows.at(-1)!.balance,
    volume,
  };
}
/** The most one sale put into an income account in the 30 days up to a date: what a return is measured against. */
export function biggestSale(book: Book, account: string, date: string): number {
  const from = iso(new Date(Date.parse(date) - 29 * 86400000));
  let most = 0;
  for (const e of book.entries.values())
    if (e.kind === "sale" && !e.deleted_at && e.date >= from && e.date <= date)
      most = Math.max(
        most,
        sum((book.lines.get(e.id) ?? []).filter(l => l.account_id === account).map(l => l.credit)),
      );
  return most;
}
export function percentageChange(now: number, before: number): number | null {
  return before ? safe(round((BigInt(now) - BigInt(before)) * 100n, BigInt(Math.abs(before)))) : null;
}

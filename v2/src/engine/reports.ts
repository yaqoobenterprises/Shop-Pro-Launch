import type { Book } from "./book";
import type { Account, Line } from "./types";
import { fail, numericDivide, safe } from "./math";
import { formatQty } from "../lib/qty";
import { compare } from "./indexes";
export { profitSummary, overviewReport, peopleSummary, pendingCount, dailySeries, previousPeriod, previewDraft, itemRowTotals, itemDefaultCost, biggestSale, personStatement, flowTotals, popularAccounts, percentageChange } from "./daily-reports";

const direction = (a: Account) => (a.normal === "dr" ? 1n : -1n);
const signed = (l: Line) => BigInt(l.debit) - BigInt(l.credit);
const fields = (a: Account) => ({
  account_id: a.id,
  code: a.code,
  name: a.name,
  type: a.type,
  role: a.role,
});
const byCode = (b: Book) =>
  [...b.accounts.values()].sort((a, c) => a.code - c.code);
function ordered(book: Book, lines: Line[]) {
  return lines.sort(
    (a, b) =>
      compare(book.entries.get(a.entry_id)!, book.entries.get(b.entry_id)!) ||
      a.id - b.id,
  );
}
export function accountBalances(book: Book, to: string) {
  return byCode(book).map((a) => {
    const s = book.indexes.sum(`a:${a.id}`, `${to}|\uffff`);
    return {
      ...fields(a),
      debit: s.debit,
      credit: s.credit,
      balance: safe(BigInt(s.value) * direction(a)),
    };
  });
}
export function personBalances(book: Book, to: string) {
  const result: { person_id: string; account_id: string; balance: number }[] =
    [];
  for (const p of book.people.values())
    for (const a of book.accounts.values())
      if (a.control) {
        const s = book.indexes.sum(`p:${a.id}:${p.id}`, `${to}|\uffff`),
          balance = safe(BigInt(s.value) * direction(a));
        if (balance)
          result.push({ person_id: p.id, account_id: a.id, balance });
      }
  return result.sort(
    (a, b) =>
      a.person_id.localeCompare(b.person_id) ||
      a.account_id.localeCompare(b.account_id),
  );
}
export function profitAndLoss(book: Book, from: string, to: string) {
  return byCode(book)
    .filter((a) => a.type === "income" || a.type === "expense")
    .map((a) => ({
      ...fields(a),
      amount: safe(
        book.indexes
          .rows(`a:${a.id}`)
          .filter(
            (l) =>
              l.date >= from &&
              l.date <= to &&
              book.entries.get(l.entry_id)!.kind !== "close",
          )
          .reduce((s, l) => s + signed(l) * direction(a), 0n),
      ),
    }));
}
export function ledger(
  book: Book,
  account: string | null,
  person: string | null,
  from: string,
  to: string,
) {
  const a = account ? book.account(account) : undefined;
  if (!a && !person) fail("person", "Choose a person");
  if (person && !book.people.has(person)) fail("person", "Choose a person");
  const lines = ordered(
    book,
    a
      ? book.indexes.rows(person ? `p:${a.id}:${person}` : `a:${a.id}`)
      : [...book.accounts.values()]
          .filter((a) => a.control)
          .flatMap((a) => book.indexes.rows(`p:${a.id}:${person}`)),
  ).filter((l) => l.date <= to);
  const dir = a ? direction(a) : 1n;
  let balance = lines
    .filter((l) => l.date < from)
    .reduce((s, l) => s + signed(l) * dir, 0n);
  const opening = balance * dir;
  const result: {
    entry_id: string | null;
    date: string;
    entry_no: number | null;
    memo: string;
    debit: number;
    credit: number;
    balance: number;
  }[] = [
    {
      entry_id: null,
      date: from,
      entry_no: null,
      memo: "Opening balance",
      debit: safe(opening > 0n ? opening : 0n),
      credit: safe(opening < 0n ? -opening : 0n),
      balance: safe(balance),
    },
  ];
  for (const l of lines)
    if (l.date >= from) {
      balance += signed(l) * dir;
      result.push({
        entry_id: l.entry_id,
        date: l.date,
        entry_no: l.entry_no,
        memo: book.entries.get(l.entry_id)!.memo,
        debit: l.debit,
        credit: l.credit,
        balance: safe(balance),
      });
    }
  return result;
}
export function ageing(book: Book, role: string | null, to: string) {
  if (role !== "receivable" && role !== "payable")
    fail("account", "Choose receivables or payables");
  const a = book.roleAccount(role),
    result: {
      person_id: string;
      total: number;
      d0_30: number;
      d31_60: number;
      d61_90: number;
      d90_plus: number;
    }[] = [];
  for (const p of book.people.values()) {
    const movements = new Map<string, { date: string; value: bigint }>();
    for (const l of book.indexes.rows(`p:${a.id}:${p.id}`))
      if (l.date <= to) {
        const m = movements.get(l.entry_id) ?? { date: l.date, value: 0n };
        m.value += signed(l) * direction(a);
        movements.set(l.entry_id, m);
      }
    const due = [...movements.values()].reduce((s, m) => s + m.value, 0n),
      buckets = [0n, 0n, 0n, 0n];
    let newer = 0n;
    for (const m of [...movements.values()].reverse())
      if (m.value > 0n) {
        const available = due - newer,
          value =
            available <= 0n ? 0n : available < m.value ? available : m.value;
        const age = (Date.parse(to) - Date.parse(m.date)) / 86_400_000;
        const bucket = age <= 30 ? 0 : age <= 60 ? 1 : age <= 90 ? 2 : 3;
        buckets[bucket] = buckets[bucket]! + value;
        newer += m.value;
      }
    const total = buckets.reduce((s, v) => s + v, 0n);
    if (total)
      result.push({
        person_id: p.id,
        total: safe(total),
        d0_30: safe(buckets[0]!),
        d31_60: safe(buckets[1]!),
        d61_90: safe(buckets[2]!),
        d90_plus: safe(buckets[3]!),
      });
  }
  return result.sort((a, b) => a.person_id.localeCompare(b.person_id));
}
function sqlQty(q: number) {
  const value = formatQty(q);
  return value.includes(".")
    ? value.padEnd(value.indexOf(".") + 4, "0")
    : `${value}.000`;
}
export function stockOnHand(book: Book, to: string) {
  return [...book.items.values()]
    .sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : a.id.localeCompare(b.id),
    )
    .map((i) => {
      const s = book.indexes.sum(`i:${i.id}`, `${to}|\uffff`);
      const unit =
        s.qtyMilli > 0
          ? numericDivide(String(s.value), sqlQty(s.qtyMilli))
          : s.last
            ? numericDivide(String(s.last.debit), sqlQty(s.last.qtyMilli!))
            : "0";
      return {
        item_id: i.id,
        qty: s.qtyMilli
          ? sqlQty(s.qtyMilli)
          : book.indexes.rows(`i:${i.id}`).some((l) => l.date <= to)
            ? "0.000"
            : "0",
        value: s.value,
        unit_cost: unit,
      };
    });
}
export function stockCard(book: Book, item: string, from: string, to: string) {
  book.item(item);
  const lines = book.indexes.rows(`i:${item}`).filter((l) => l.date <= to);
  let qty = lines
      .filter((l) => l.date < from)
      .reduce((s, l) => s + BigInt(l.qtyMilli ?? 0), 0n),
    value = lines
      .filter((l) => l.date < from)
      .reduce((s, l) => s + signed(l), 0n);
  const result: {
    entry_id: string | null;
    date: string;
    entry_no: number | null;
    memo: string;
    qty: string;
    value: number;
    running_qty: string;
    running_value: number;
  }[] = [
    {
      entry_id: null,
      date: from,
      entry_no: null,
      memo: "Opening balance",
      qty: lines.some((l) => l.date < from) ? sqlQty(safe(qty)) : "0",
      value: safe(value),
      running_qty: lines.some((l) => l.date < from) ? sqlQty(safe(qty)) : "0",
      running_value: safe(value),
    },
  ];
  for (const l of lines)
    if (l.date >= from) {
      qty += BigInt(l.qtyMilli ?? 0);
      value += signed(l);
      result.push({
        entry_id: l.entry_id,
        date: l.date,
        entry_no: l.entry_no,
        memo: book.entries.get(l.entry_id)!.memo,
        qty: sqlQty(l.qtyMilli!),
        value: safe(signed(l)),
        running_qty: sqlQty(safe(qty)),
        running_value: safe(value),
      });
    }
  return result;
}

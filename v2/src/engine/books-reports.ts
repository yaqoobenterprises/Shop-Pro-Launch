import type { Book } from "./book";
import type { Draft, AccountType } from "./types";
import { EngineError } from "./types";
import { safe, round, valueAt } from "./math";
import {
  accountBalances,
  ageing,
  ledger,
  personBalances,
  profitAndLoss,
  stockCard,
  stockOnHand,
} from "./reports";
import { compare } from "./indexes";
import { parseQty } from "../lib/qty";
export const sumMoney = (values: number[]) => safe(values.reduce((s, v) => s + BigInt(v), 0n));
export const accountTypes: AccountType[] = ["asset", "liability", "equity", "income", "expense"];
export function roundedUnitCost(text: string) {
  const [whole = "0", fraction = ""] = text.split(".");
  return safe(round(BigInt(whole + fraction), 10n ** BigInt(fraction.length)));
}
export function inventoryReport(book: Book, to: string) {
  const stock = stockOnHand(book, to);
  const rows = stock.map(s => ({ ...s, item: book.items.get(s.item_id)!, qtyMilli: parseQty(s.qty) }));
  return {
    rows,
    value: sumMoney(rows.map(r => r.value)),
    count: rows.filter(r => !r.item.archived_at).length,
    out: rows.filter(r => !r.item.archived_at && r.qtyMilli <= 0).length,
  };
}
export function adjustmentPreview(book: Book, draft: Draft, editing = false) {
  const copy = book.fork(),
    entry = editing ? copy.update(draft.id, draft) : copy.post(draft);
  const id = entry.item_ids[0]!;
  const result = inventoryReport(copy, draft.date).rows.find(r => r.item_id === id)!;
  if (result.qtyMilli < 0) throw new EngineError("qty", "Stock would go below zero");
  return { entry, lines: copy.lines.get(entry.id)!, ...result };
}
export function stockCardReport(book: Book, item: string, from: string, to: string) {
  return stockCard(book, item, from, to).map((r, i) => ({
    ...r,
    id: String(i),
    qtyMilli: parseQty(r.qty),
    runningQtyMilli: parseQty(r.running_qty),
  }));
}
export function duesReport(book: Book, receivable: boolean, to: string) {
  const role = receivable ? "receivable" : "payable",
    account = book.roleAccount(role);
  const rows = ageing(book, role, to)
    .map(r => {
      let left = r.total,
        oldest = to;
      for (const l of book.indexes
        .rows(`p:${account.id}:${r.person_id}`)
        .filter(l => l.date <= to && (receivable ? l.debit : l.credit) > 0)
        .reverse()) {
        if (left <= 0) break;
        oldest = l.date;
        left = sumMoney([left, -(receivable ? l.debit : l.credit)]);
      }
      return {
        ...r,
        id: r.person_id,
        name: book.people.get(r.person_id)!.name,
        days: Math.floor((Date.parse(to) - Date.parse(oldest)) / 86400000),
      };
    })
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  const advances = personBalances(book, to)
    .filter(
      r => book.accounts.get(r.account_id)?.role === (receivable ? "customer_advance" : "supplier_advance"),
    )
    .map(r => ({ ...r, id: r.person_id, name: book.people.get(r.person_id)!.name }));
  return {
    rows,
    advances,
    total: sumMoney(rows.map(r => r.total)),
    overdue: sumMoney(rows.map(r => sumMoney([r.d31_60, r.d61_90, r.d90_plus]))),
    advance: sumMoney(advances.map(r => r.balance)),
  };
}
/** Money borrowed from each lender: how much came in, how much went back, what is still owed and since when. */
export function loansReport(book: Book, to: string) {
  const account = book.roleAccount("loan"),
    people = new Map<string, { borrowed: bigint; repaid: bigint; since: string }>();
  for (const l of book.indexes.rows(`a:${account.id}`)) {
    if (l.date > to || !l.person_id) continue;
    const r = people.get(l.person_id) ?? { borrowed: 0n, repaid: 0n, since: l.date };
    r.borrowed += BigInt(l.credit);
    r.repaid += BigInt(l.debit);
    if (l.date < r.since) r.since = l.date;
    people.set(l.person_id, r);
  }
  const rows = [...people]
    .map(([id, r]) => ({
      id,
      name: book.people.get(id)!.name,
      borrowed: safe(r.borrowed),
      repaid: safe(r.repaid),
      owed: safe(r.borrowed - r.repaid),
      since: r.since,
    }))
    .filter(r => r.borrowed || r.repaid)
    .sort((a, b) => b.owed - a.owed || a.name.localeCompare(b.name));
  return { rows, owed: sumMoney(rows.map(r => r.owed)), lenders: rows.filter(r => r.owed > 0).length };
}
export function journalTotals(lines: { debit: number; credit: number }[]) {
  const debit = sumMoney(lines.map(l => l.debit)),
    credit = sumMoney(lines.map(l => l.credit));
  return {
    debit,
    credit,
    difference: sumMoney([debit, -credit]),
    balanced:
      lines.length >= 2 && debit > 0 && debit === credit && lines.every(l => l.debit > 0 !== l.credit > 0),
  };
}
export function journalReport(book: Book, from: string, to: string, search = "") {
  const q = search.toLowerCase();
  return [...book.entries.values()]
    .filter(
      e =>
        !e.deleted_at &&
        e.date >= from &&
        e.date <= to &&
        (!q ||
          [
            e.no,
            e.kind,
            e.memo,
            ...e.person_ids.map(id => book.people.get(id)?.name),
            ...(book.lines.get(e.id) ?? []).map(l => book.accounts.get(l.account_id)?.name),
          ]
            .join(" ")
            .toLowerCase()
            .includes(q)),
    )
    .sort(compare)
    .reverse()
    .map(entry => ({
      entry,
      lines: [...(book.lines.get(entry.id) ?? [])].sort(
        (a, b) => Number(!!b.debit) - Number(!!a.debit) || a.id - b.id,
      ),
    }));
}
export function ledgerReport(
  book: Book,
  account: string | null,
  person: string | null,
  from: string,
  to: string,
) {
  const rows = ledger(book, account, person, from, to),
    normal = account ? book.accounts.get(account)!.normal : "dr";
  return {
    rows: rows.map((r, i) => ({ ...r, id: String(i) })),
    normal,
    opening: rows[0]!.balance,
    debit: sumMoney(rows.slice(1).map(r => r.debit)),
    credit: sumMoney(rows.slice(1).map(r => r.credit)),
    closing: rows.at(-1)!.balance,
  };
}
export function accountsReport(book: Book, to: string, archived = false) {
  const rows = accountBalances(book, to).map(r => ({ ...r, account: book.accounts.get(r.account_id)! }));
  return accountTypes.map(type => {
    const accounts = rows.filter(r => r.type === type && (archived || !r.account.archived_at));
    return {
      type,
      rows: accounts,
      total: sumMoney(
        accounts.map(r =>
          r.account.normal === (type === "asset" || type === "expense" ? "dr" : "cr")
            ? r.balance
            : -r.balance,
        ),
      ),
    };
  });
}
export function profitReport(book: Book, from: string, to: string) {
  const rows = profitAndLoss(book, from, to);
  const income = sumMoney(rows.filter(r => r.type === "income").map(r => r.amount)),
    expense = sumMoney(rows.filter(r => r.type === "expense").map(r => r.amount));
  return {
    income,
    expense,
    net: sumMoney([income, -expense]),
    rows: rows.map(r => ({
      ...r,
      share: (r.type === "income" ? income : expense)
        ? safe(round(BigInt(r.amount) * 100n, BigInt(r.type === "income" ? income : expense)))
        : 0,
    })),
  };
}
export function balanceSheetReport(book: Book, to: string) {
  const rows = accountBalances(book, to),
    assets = rows.filter(r => r.type === "asset"),
    liabilities = rows.filter(r => r.type === "liability");
  const equity = rows
    .filter(r => r.type === "equity")
    .map(r => ({ ...r, balance: book.accounts.get(r.account_id)!.normal === "dr" ? -r.balance : r.balance }));
  // Current nominal balances exclude amounts already moved to retained profit by close.
  const profit = sumMoney(
    rows
      .filter(r => r.type === "income" || r.type === "expense")
      .map(r => (r.type === "income" ? r.balance : -r.balance)),
  );
  const assetTotal = sumMoney(assets.map(r => r.balance)),
    otherTotal = sumMoney([...liabilities.map(r => r.balance), ...equity.map(r => r.balance), profit]);
  return {
    assets,
    liabilities,
    equity,
    profit,
    assetTotal,
    otherTotal,
    difference: sumMoney([assetTotal, -otherTotal]),
  };
}
/** Value of opening stock (Dr Inventory, Cr Capital) for the add-item and opening-stock drawers. */
export function openingStockValue(qtyMilli: number, unitCost: number): number {
  if (!Number.isSafeInteger(qtyMilli) || qtyMilli <= 0 || !Number.isSafeInteger(unitCost) || unitCost < 0)
    return 0;
  return valueAt(qtyMilli, unitCost);
}

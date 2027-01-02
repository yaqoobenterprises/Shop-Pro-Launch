import type { Book } from "../../engine/book";
import type { Draft, Entry, EntryKind, PersonKind } from "../../engine/types";
import { EngineError } from "../../engine/types";
import { object } from "../../engine/validation";
import { round } from "../../engine/math";
import { formatMoney, parseAmount } from "../../lib/money";
import { formatQty, parseQty } from "../../lib/qty";
import { popularAccounts } from "../../engine/daily-reports";
export const primaryKinds = ["sale", "expense", "receive", "pay"] as const;
export const moreKinds = [
  "purchase",
  "sale_return",
  "purchase_return",
  "transfer",
  "owner_in",
  "owner_out",
  "loan_in",
  "loan_out",
] as const;
export const quickKinds: readonly EntryKind[] = [...primaryKinds, ...moreKinds];
export const personKinds: Partial<Record<EntryKind, PersonKind>> = {
  sale: "customer",
  receive: "customer",
  expense: "supplier",
  purchase: "supplier",
  pay: "supplier",
  loan_in: "lender",
  loan_out: "lender",
  sale_return: "customer",
  purchase_return: "supplier",
};
export type ItemRow = {
  key: string;
  item: string;
  qty: string;
  price: string;
  /** Buying only: what the whole row cost, when that is what was typed. It wins over the cost of one. */
  total?: string;
};
export type FormDraft = {
  id: string;
  created_at: string;
  kind: EntryKind;
  mode: "amount" | "items";
  amount: string;
  rows: ItemRow[];
  category: string;
  method: "cash" | "bank" | "credit";
  account: string;
  to: string;
  person: string;
  date: string;
  memo: string;
  original?: unknown;
  /** A sale return of a known sale: its stock comes back at that sale's exact cost (audit F-001). */
  sale?: string;
  /** Recording a monthly bill: which bill and which month ("2026-12"); kept on the expense. */
  bill?: { id: string; month: string };
};
export const newRow = (): ItemRow => ({ key: crypto.randomUUID(), item: "", qty: "", price: "" });
/** Purchases and purchase returns are always by item; sales and sale returns can be by amount or by item. */
export const itemsMode = (q: FormDraft) =>
  q.kind === "purchase" ||
  q.kind === "purchase_return" ||
  ((q.kind === "sale" || q.kind === "sale_return") && q.mode === "items");
export const buying = (kind: EntryKind) => kind === "purchase" || kind === "purchase_return";
export const canCredit = (kind: EntryKind) =>
  ["sale", "expense", "purchase", "sale_return", "purchase_return"].includes(kind);
export const needsPerson = (q: FormDraft) =>
  (canCredit(q.kind) && q.method === "credit") || ["receive", "pay", "loan_in", "loan_out"].includes(q.kind);
export function freshDraft(book: Book, kind: EntryKind = "sale", date = book.today): FormDraft {
  const cash = book.roleAccount("cash").id,
    banks = [...book.accounts.values()].filter(a => a.role === "bank" && !a.archived_at);
  return {
    id: crypto.randomUUID(),
    created_at: new Date().toISOString(),
    kind,
    mode: buying(kind) ? "items" : "amount",
    amount: "",
    rows: buying(kind) ? [newRow()] : [],
    category: popularAccounts(book, kind === "expense" ? "expense" : "income")[0]?.id ?? "",
    method: "cash",
    account: cash,
    to: banks[0]?.id ?? "",
    person: "",
    date,
    memo: "",
  };
}
/** A form still on the day it was showing as "Today" moves to the new day; a date the person picked stays. */
export const followToday = <T extends { date: string }>(q: T, shown: string, today: string): T =>
  today && shown !== today && q.date === shown ? { ...q, date: today } : q;
export function formFromEntry(
  book: Book,
  e: Pick<Entry, "id" | "kind" | "input" | "date" | "memo">,
): FormDraft {
  const i = object(e.input),
    rows = Array.isArray(i.items)
      ? i.items.map(raw => {
          const r = object(raw);
          return {
            key: crypto.randomUUID(),
            item: String(r.item_id ?? ""),
            qty: formatQty(Number(r.qtyMilli)),
            price: formatMoney(Number(r.unit_price ?? r.unit_cost ?? 0)),
            ...(buying(e.kind) && Number.isSafeInteger(r.amount)
              ? { total: formatMoney(Number(r.amount)) }
              : {}),
          };
        })
      : [];
  const money = book.accounts.get(String(i.money_account_id ?? ""));
  return {
    ...freshDraft(book, e.kind, e.date),
    id: e.id,
    amount: i.amount ? formatMoney(Number(i.amount)) : "",
    rows,
    mode: rows.length ? "items" : "amount",
    category: String(i.income_account_id ?? i.expense_account_id ?? ""),
    method: money ? (money.role === "cash" ? "cash" : "bank") : canCredit(e.kind) ? "credit" : "cash",
    account: String(i.money_account_id ?? i.from_account_id ?? ""),
    to: String(i.to_account_id ?? ""),
    person: String(i.person_id ?? ""),
    memo: e.memo,
    original: e.input,
    ...(i.sale_id ? { sale: String(i.sale_id) } : {}),
    ...(typeof i.bill_id === "string" && typeof i.bill_month === "string"
      ? { bill: { id: i.bill_id, month: i.bill_month } }
      : {}),
  };
}
export function pricePaisa(text: string): number {
  if (/^0(?:\.0{1,2})?$/.test(text.trim())) return 0;
  const parsed = parseAmount(text);
  if (!parsed.ok) throw new EngineError("amount", "Enter an amount");
  return parsed.paisa;
}
/** The cost of one, to the nearest paisa: shown and kept beside the row's amount, never used in the books. */
export const costOfOne = (amount: number, qtyMilli: number) =>
  Number(round(BigInt(amount) * 1000n, BigInt(qtyMilli)));
/** A buying row whose total was typed (or whose quantity changed under a typed total) shows what one costs. */
export function withTotal(r: ItemRow): ItemRow {
  if (r.total === undefined) return r;
  try {
    return { ...r, price: formatMoney(costOfOne(pricePaisa(r.total), parseQty(r.qty))) };
  } catch {
    return { ...r, price: "" };
  }
}
export function toDraft(q: FormDraft): Draft {
  if (!quickKinds.includes(q.kind))
    return { id: q.id, kind: q.kind, date: q.date, memo: q.memo, input: q.original };
  const input: Record<string, unknown> = {};
  if (itemsMode(q)) {
    input.items = q.rows.map(r => {
      let qtyMilli: number;
      try {
        qtyMilli = parseQty(r.qty);
      } catch {
        throw new EngineError("qty", "Enter a quantity with at most 3 decimals");
      }
      if (buying(q.kind) && r.total !== undefined) {
        try {
          const amount = pricePaisa(r.total);
          return { item_id: r.item, qtyMilli, unit_cost: costOfOne(amount, qtyMilli), amount };
        } catch {
          throw new EngineError("item", "Enter a cost on every row");
        }
      }
      let price: number;
      try {
        price = pricePaisa(r.price);
      } catch {
        throw new EngineError("item", `Enter a ${buying(q.kind) ? "cost" : "price"} on every row`);
      }
      return { item_id: r.item, qtyMilli, [buying(q.kind) ? "unit_cost" : "unit_price"]: price };
    });
  } else {
    const parsed = parseAmount(q.amount);
    if (!parsed.ok) throw new EngineError("amount", "Enter an amount");
    input.amount = parsed.paisa;
  }
  if ((q.kind === "sale" || q.kind === "sale_return") && !itemsMode(q)) input.income_account_id = q.category;
  if (q.kind === "expense") input.expense_account_id = q.category;
  // A cash refund of a sale on credit still belongs to that sale's customer.
  if (needsPerson(q) || (q.kind === "sale_return" && q.sale && itemsMode(q) && q.person))
    input.person_id = q.person;
  if (q.kind === "transfer") {
    input.from_account_id = q.account;
    input.to_account_id = q.to;
  } else input.money_account_id = q.method === "credit" && canCredit(q.kind) ? null : q.account;
  if (q.kind === "sale_return" && q.sale && itemsMode(q)) input.sale_id = q.sale;
  if (q.kind === "expense" && q.bill) {
    input.bill_id = q.bill.id;
    input.bill_month = q.bill.month;
  }
  return { id: q.id, created_at: q.created_at, kind: q.kind, date: q.date, memo: q.memo, input };
}
/** What is still with the customer from each row of a sale, in milli units, after the returns already made of it.
 *  A returned unit is taken from the row sold at its price, or else the cheapest row that sold for more. */
export function leftToReturn(book: Book, sale: Entry): number[] {
  const rowsOf = (e: Entry) => {
    const items = object(e.input).items;
    return (Array.isArray(items) ? items : [])
      .map(object)
      .map(r => ({ item: String(r.item_id), price: Number(r.unit_price), qty: Number(r.qtyMilli) }));
  };
  const rows = rowsOf(sale),
    byPrice = [...rows].sort((a, b) => a.price - b.price);
  for (const e of book.entries.values()) {
    if (e.kind !== "sale_return" || e.deleted_at || object(e.input).sale_id !== sale.id) continue;
    for (const back of rowsOf(e))
      for (const row of byPrice)
        if (row.item === back.item && row.price >= back.price) {
          const taken = Math.min(row.qty, back.qty);
          row.qty -= taken;
          back.qty -= taken;
        }
  }
  return rows.map(r => r.qty);
}
/** A return form filled from a sale with items: what is still out of it, its prices, customer and payment, linked to the sale. */
export function returnOf(book: Book, sale: Entry): FormDraft {
  const original = formFromEntry(book, sale),
    left = leftToReturn(book, sale);
  const rows = original.rows
    .map((r, i) => ({ ...r, qty: formatQty(left[i]!) }))
    .filter((_, i) => left[i]! > 0);
  return {
    ...original,
    rows: rows.length ? rows : [newRow()],
    id: crypto.randomUUID(),
    created_at: new Date().toISOString(),
    kind: "sale_return",
    date: book.today,
    memo: `Return of sale #${sale.no ?? ""}`.trim(),
    original: undefined,
    sale: sale.id,
  };
}

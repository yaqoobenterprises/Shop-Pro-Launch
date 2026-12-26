import { z } from "zod";
import { round } from "./math";
// Zod's optional code-generation probe violates the production script CSP.
z.config({ jitless: true });
export { EngineError } from "./math";
export type AccountType =
  "asset" | "liability" | "equity" | "income" | "expense";
export type PersonKind = "customer" | "supplier" | "lender";
export type AccountRole =
  | "cash"
  | "bank"
  | "receivable"
  | "supplier_advance"
  | "inventory"
  | "payable"
  | "customer_advance"
  | "loan"
  | "capital"
  | "drawings"
  | "profit"
  | "cogs";
export const kinds = [
  "sale",
  "purchase",
  "expense",
  "receive",
  "pay",
  "transfer",
  "owner_in",
  "owner_out",
  "loan_in",
  "loan_out",
  "stock_adjust",
  "opening",
  "sale_return",
  "purchase_return",
  "journal",
  "close",
] as const;
export type EntryKind = (typeof kinds)[number];
export interface Row {
  id: string;
  created_at: string;
  updated_at: string;
  version: number;
}
export interface Organization extends Row {
  name: string;
  currency: string;
  timezone: string;
  fy_start_month: number;
  lock_date: string | null;
  phone: string | null;
  address: string | null;
}
export interface Master extends Row {
  org_id: string;
  name: string;
  archived_at: string | null;
}
export interface Account extends Master {
  code: number;
  type: AccountType;
  normal: "dr" | "cr";
  role: AccountRole | null;
  control: PersonKind | null;
  is_system: boolean;
}
export interface Person extends Master {
  kind: PersonKind;
  phone: string | null;
  note: string | null;
  photo_path: string | null;
}
/** A monthly bill (rent, electricity): a reminder only. Recording it posts an ordinary expense whose
 *  input carries bill_id and bill_month ("2026-12"). amount null means it changes every month. */
export interface Bill extends Master {
  expense_account_id: string;
  person_id: string | null;
  amount: number | null;
  due_day: number;
  starts_on: string;
  next_amount: number | null;
  next_from: string | null;
  note: string | null;
}
export interface Item extends Master {
  note?: string | null;
  sku: string | null;
  unit: string;
  sale_price: number;
  income_account_id: string;
}
export interface Entry extends Row {
  edit_version: number;
  org_id: string;
  no: number | null;
  date: string;
  kind: EntryKind;
  memo: string;
  input: unknown;
  person_id: string | null;
  person_ids: string[];
  item_ids: string[];
  amount: number;
  device_id: string | null;
  created_by: string | null;
  deleted_at: string | null;
  pending: boolean;
}
export interface Line {
  id: number;
  org_id: string;
  entry_id: string;
  entry_no: number | null;
  date: string;
  account_id: string;
  person_id: string | null;
  item_id: string | null;
  qtyMilli: number | null;
  debit: number;
  credit: number;
}
export interface Draft {
  id: string;
  kind: EntryKind;
  date: string;
  memo?: string;
  input: unknown;
  device_id?: string | null;
  created_at?: string;
}
// RPC inputs use decimal JSON quantities; engine inputs use integer qtyMilli.
// SQL intentionally ignores unknown properties, so schemas preserve them too.
const id = z
    .string()
    .regex(/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i),
  money = z.number().int().min(1).max(99_999_999_999),
  price = z.number().int().min(0).max(99_999_999_999);
const qtyMilli = z.number().int().positive().max(9_999_999_999);
const person = { person_id: id.nullish(), money_account_id: id.nullish() };
const sale = z
  .object({
    items: z
      .array(
        z.object({ item_id: id, qtyMilli, unit_price: price }).passthrough(),
      )
      .optional(),
    amount: money.optional(),
    income_account_id: id.nullish(),
    ...person,
  })
  .passthrough()
  .refine((i) => {
    if (
      !Number.isSafeInteger(i.amount ?? 0) ||
      !(i.items ?? []).every(
        (r) =>
          Number.isSafeInteger(r.qtyMilli) &&
          Number.isSafeInteger(r.unit_price),
      )
    )
      return false;
    const total = (i.items ?? []).reduce(
      (n, r) => n + round(BigInt(r.qtyMilli) * BigInt(r.unit_price), 1000n),
      BigInt(i.amount ?? 0),
    );
    return (
      total > 0n &&
      total <= 99_999_999_999n &&
      (i.amount === undefined || !!i.income_account_id) &&
      (!!i.money_account_id || !!i.person_id)
    );
  });
const purchase = z
  .object({
    items: z
      .array(
        // amount: what the whole row cost; it wins over unit_cost, the rounded cost of one.
        z.object({ item_id: id, qtyMilli, unit_cost: price.optional(), amount: price.optional() }).passthrough(),
      )
      .min(1),
    ...person,
  })
  .passthrough()
  .refine(
    (i) =>
      (!!i.money_account_id || !!i.person_id) &&
      i.items.every(
        (r) =>
          Number.isSafeInteger(r.qtyMilli) && Number.isSafeInteger(r.amount ?? r.unit_cost),
      ) &&
      i.items.reduce(
        (n, r) => n + (r.amount === undefined ? round(BigInt(r.qtyMilli) * BigInt(r.unit_cost!), 1000n) : BigInt(r.amount)),
        0n,
      ) <= 99_999_999_999n,
  );
const expense = z
  .object({ amount: money, expense_account_id: id, ...person })
  .passthrough()
  .refine((i) => !!i.money_account_id || !!i.person_id);
const receive = z
  .object({ amount: money, money_account_id: id, person_id: id })
  .passthrough();
const transfer = z
  .object({ amount: money, from_account_id: id, to_account_id: id })
  .passthrough()
  .refine((i) => i.from_account_id !== i.to_account_id);
const owner = z.object({ amount: money, money_account_id: id }).passthrough();
const stock_adjust = z
  .object({
    item_id: id,
    qtyMilli: z
      .number()
      .int()
      .min(-9_999_999_999)
      .max(9_999_999_999)
      .refine((n) => n !== 0),
    unit_cost: price.nullish(),
  })
  .passthrough();
const opening = z.union([
  z.object({ item_id: id, qtyMilli, unit_cost: price }).passthrough(),
  z
    .object({
      account_id: id,
      person_id: id.nullish(),
      amount: money,
      side: z.enum(["dr", "cr"]).nullish(),
    })
    .passthrough(),
]);
const journal = z
  .object({
    lines: z
      .array(
        z
          .object({
            account_id: id,
            person_id: id.nullish(),
            debit: price,
            credit: price,
          })
          .passthrough()
          .refine((l) => l.debit > 0 !== l.credit > 0),
      )
      .min(2)
      .max(60),
  })
  .passthrough()
  .refine(
    (i) =>
      i.lines.every(
        (l) => Number.isSafeInteger(l.debit) && Number.isSafeInteger(l.credit),
      ) &&
      i.lines.reduce((v, l) => v + BigInt(l.debit) - BigInt(l.credit), 0n) ===
        0n,
  );
export const inputSchemas = {
  sale,
  purchase,
  expense,
  receive,
  pay: receive,
  transfer,
  owner_in: owner,
  owner_out: owner,
  loan_in: receive,
  loan_out: receive,
  stock_adjust,
  opening,
  journal,
  sale_return: sale,
  purchase_return: purchase,
};
export type SaleInput = z.infer<typeof sale>;
export type PurchaseInput = z.infer<typeof purchase>;
export type ExpenseInput = z.infer<typeof expense>;
export type ReceiveInput = z.infer<typeof receive>;
export type PayInput = ReceiveInput;
export type TransferInput = z.infer<typeof transfer>;
export type OwnerInInput = z.infer<typeof owner>;
export type OwnerOutInput = OwnerInInput;
export type LoanInInput = ReceiveInput;
export type LoanOutInput = ReceiveInput;
export type StockAdjustInput = z.infer<typeof stock_adjust>;
export type OpeningInput = z.infer<typeof opening>;
export type JournalInput = z.infer<typeof journal>;

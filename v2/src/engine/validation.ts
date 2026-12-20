import { parseQty, formatQty } from "../lib/qty";
import { fail, LIMIT } from "./math";
export type Json = Record<string, unknown>;
export function object(value: unknown): Json {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Json)
    : {};
}
export function uuid(j: Json, key: string): string | null {
  const v = j[key];
  if (v === null || v === undefined || v === "") return null;
  const text = typeof v === "string" ? v.replace(/^\{(.*)\}$/, "$1") : "";
  if (!/^[\da-f]{4}(?:-?[\da-f]{4}){7}$/i.test(text))
    fail("invalid", "Choose a valid record");
  const hex = text.replaceAll("-", "").toLowerCase();
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
export function integer(
  j: Json,
  key: string,
  min = 1,
  max = LIMIT,
  message = "Enter an amount",
): number {
  const n = j[key];
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n < min || n > max)
    fail("amount", message);
  return n;
}
export function quantity(j: Json, signed = false): number {
  const q = j.qtyMilli;
  if (
    typeof q !== "number" ||
    !Number.isSafeInteger(q) ||
    !q ||
    Math.abs(q) > 9_999_999_999 ||
    (!signed && q < 0)
  )
    fail("qty", "Enter a quantity");
  return q;
}
export function refs(value: unknown, suffix: string): string[] {
  const result = new Set<string>();
  const visit = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(visit);
    else if (v !== null && typeof v === "object")
      for (const [key, child] of Object.entries(v)) {
        if (key.endsWith(suffix) && typeof child === "string") {
          const id = uuid({ [key]: child }, key);
          if (id) result.add(id);
        } else if (child && typeof child === "object") visit(child);
      }
  };
  visit(value);
  return [...result].sort();
}
/** SQL decimal quantities enter and leave here, never in the accounting calculations. */
export function inputFromSql(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(inputFromSql);
  if (value !== null && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => {
        if (k !== "qty") return [k, inputFromSql(v)];
        try {
          return [
            "qtyMilli",
            typeof v === "number" ? parseQty(String(v)) : NaN,
          ];
        } catch {
          return ["qtyMilli", NaN];
        }
      }),
    );
  return value;
}
export function inputToSql(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(inputToSql);
  if (value !== null && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) =>
        k === "qtyMilli"
          ? ["qty", Number(formatQty(v as number))]
          : [k, inputToSql(v)],
      ),
    );
  return value;
}
export function displayDate(date: string): string {
  const [y, m, d] = date.split("-");
  return `${d} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m) - 1]} ${y}`;
}
export function validDate(date: unknown): date is string {
  return (
    typeof date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    !Number.isNaN(Date.parse(date)) &&
    new Date(date).toISOString().slice(0, 10) === date
  );
}

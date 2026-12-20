/** Quantity conversion happens only at the SQL/UI edges. Internally use thousandths. */
export function parseQty(text: string): number {
  const match = /^([+-]?)(\d+)(?:\.(\d{1,3}))?$/.exec(text.trim());
  if (!match) throw new RangeError("Enter a quantity");
  const value =
    (match[1] === "-" ? -1n : 1n) *
    (BigInt(match[2]!) * 1000n + BigInt((match[3] ?? "").padEnd(3, "0")));
  const result = Number(value);
  if (!Number.isSafeInteger(result)) throw new RangeError("Enter a quantity");
  return result;
}
export function formatQty(qtyMilli: number): string {
  if (!Number.isSafeInteger(qtyMilli)) throw new RangeError("Enter a quantity");
  const n = BigInt(qtyMilli),
    abs = n < 0n ? -n : n;
  const fraction = (abs % 1000n).toString().padStart(3, "0").replace(/0+$/, "");
  return `${n < 0n ? "-" : ""}${abs / 1000n}${fraction ? `.${fraction}` : ""}`;
}

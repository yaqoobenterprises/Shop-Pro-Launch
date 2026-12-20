export class EngineError extends Error {
  readonly field: string | undefined;
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "EngineError";
    this.field = ({ amount: "amount", account: "category", money_account: "account",
      person: "person", item: "items", qty: "items", memo: "memo", date: "date",
      date_future: "date", date_locked: "date" } as Record<string, string>)[code];
  }
}
export function fail(code: string, message: string): never {
  throw new EngineError(code, message);
}
export const LIMIT = 99_999_999_999;
export function safe(n: bigint | number): number {
  const value = Number(n);
  if (!Number.isSafeInteger(value))
    throw new RangeError("Result exceeds safe integer range");
  return value;
}
export function round(n: bigint, d: bigint): bigint {
  if (!d) throw new RangeError("Division by zero");
  const negative = n < 0n !== d < 0n;
  n = n < 0n ? -n : n;
  d = d < 0n ? -d : d;
  const result = n / d + ((n % d) * 2n >= d ? 1n : 0n);
  return negative ? -result : result;
}
export function valueAt(qtyMilli: number, pricePaisa: number): number {
  return safe(round(BigInt(safe(qtyMilli)) * BigInt(safe(pricePaisa)), 1000n));
}
export interface StockState {
  qtyMilli: number;
  value: number;
  lastValue: number;
  lastQtyMilli: number;
}
export function averageValue(s: StockState, q: number): number {
  return safe(
    s.qtyMilli > 0
      ? round(BigInt(s.value) * BigInt(q), BigInt(s.qtyMilli))
      : s.lastQtyMilli
        ? round(BigInt(s.lastValue) * BigInt(q), BigInt(s.lastQtyMilli))
        : 0n,
  );
}
export function issueCost(s: StockState, q: number): number {
  // Full liquidation returns the complete value, including accumulated rounding.
  return Math.max(
    0,
    s.qtyMilli > 0 && q >= s.qtyMilli
      ? safe(
          BigInt(s.value) +
            round(BigInt(s.value) * BigInt(q - s.qtyMilli), BigInt(s.qtyMilli)),
        )
      : averageValue(s, q),
  );
}
/** PostgreSQL numeric division at report edges (16 significant base-10000 digits minimum). */
export function numericDivide(a: string, b: string): string {
  const parts = (s: string) => {
    const [whole = "0", fraction = ""] = s.split(".");
    const coefficient = BigInt(whole + fraction);
    const digits = s.replace(/^-/, "").split(".");
    const w = digits[0]!.replace(/^0+/, "");
    const zeros = /^(0*)/.exec(digits[1] ?? "")![1]!.length;
    const weight =
      coefficient === 0n
        ? 0
        : w
          ? Math.floor((w.length - 1) / 4)
          : -Math.floor(zeros / 4) - 1;
    const abs = coefficient < 0n ? -coefficient : coefficient;
    const exponent = fraction.length + weight * 4;
    const first =
      exponent >= 0
        ? abs / 10n ** BigInt(exponent)
        : abs * 10n ** BigInt(-exponent);
    return { coefficient, scale: fraction.length, weight, first };
  };
  const x = parts(a),
    y = parts(b);
  const weight = x.weight - y.weight - (x.first <= y.first ? 1 : 0);
  const scale = Math.max(16 - weight * 4, x.scale, y.scale, 0);
  const result = round(
    x.coefficient * 10n ** BigInt(y.scale + scale),
    y.coefficient * 10n ** BigInt(x.scale),
  );
  const abs = (result < 0n ? -result : result)
    .toString()
    .padStart(scale + 1, "0");
  return `${result < 0n ? "-" : ""}${abs.slice(0, -scale)}.${abs.slice(-scale)}`;
}

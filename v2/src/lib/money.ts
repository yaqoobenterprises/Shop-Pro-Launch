const LIMIT = 99_999_999_999n;
type Amount = { ok: true; paisa: number } | { ok: false };
// All arithmetic, including rounding, operates on integer paisa.
function divide(a: bigint, b: bigint): bigint {
  if (b === 0n) throw new Error("Division by zero");
  const negative = a < 0n !== b < 0n;
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  const value = a / b + ((a % b) * 2n >= b ? 1n : 0n);
  return negative ? -value : value;
}
export function parseAmount(text: string): Amount {
  try {
    const source = text
      .trim()
      .replace(/^Rs\s*/i, "")
      .replaceAll("−", "-")
      // "3x150" and "3×150" mean 3 times 150, the way a shopkeeper writes it.
      .replace(/(\d)\s*[x×]\s*(?=\d)/gi, "$1*");
    if (!source || source.length > 512) return { ok: false };
    const tokens =
      source.match(/(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?|[+*/-]/g) ?? [];
    if (tokens.join("") !== source.replace(/\s/g, "")) return { ok: false };
    let at = 0;
    const number = (): bigint => {
      const sign =
        tokens[at] === "-" ? (at++, -1n) : tokens[at] === "+" ? (at++, 1n) : 1n;
      const token = tokens[at++];
      if (!token || !/^\d/.test(token)) throw new Error("Choose an amount");
      const [whole = "", fraction = ""] = token.replaceAll(",", "").split(".");
      return sign * (BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0")));
    };
    const product = (): bigint => {
      let value = number();
      while (tokens[at] === "*" || tokens[at] === "/") {
        const op = tokens[at++],
          right = number();
        value =
          op === "*"
            ? divide(value * right, 100n)
            : divide(value * 100n, right);
      }
      return value;
    };
    let result = product();
    while (at < tokens.length) {
      const op = tokens[at++];
      if (op !== "+" && op !== "-") return { ok: false };
      const right = product();
      result = op === "+" ? result + right : result - right;
    }
    if (result <= 0n || result > LIMIT) return { ok: false };
    const paisa = Number(result);
    return Number.isSafeInteger(paisa) ? { ok: true, paisa } : { ok: false };
  } catch {
    return { ok: false };
  }
}
export function formatMoney(
  paisa: number,
  { rs = false, sign = false }: { rs?: boolean; sign?: boolean } = {},
): string {
  if (!Number.isSafeInteger(paisa))
    throw new RangeError("Money must be safe integer paisa");
  const n = BigInt(paisa),
    absolute = n < 0n ? -n : n;
  const whole = (absolute / 100n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const fraction = absolute % 100n;
  return `${n < 0n ? "−" : sign && n > 0n ? "+" : ""}${rs ? "Rs " : ""}${whole}${fraction ? `.${fraction.toString().padStart(2, "0")}` : ""}`;
}

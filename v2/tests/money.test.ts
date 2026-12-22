import { describe, expect, it } from "vitest";
import { formatMoney, parseAmount } from "../src/lib/money";
describe("integer paisa parsing", () => {
  it.each([
    ["1250", 125000],
    ["1,250", 125000],
    ["1250.5", 125050],
    ["1250.50", 125050],
    ["Rs 1,250", 125000],
    ["1200+350*2", 190000],
    ["0.1+0.2", 30],
    ["5−2", 300],
    ["10/4", 250],
    ["0.01*0.50", 1],
    ["1/200", 1],
    ["-1/200+1", 99],
    ["2*-0.50+3", 200],
    ["999,999,999.99", 99999999999],
    // A shopkeeper's "3 at 150" and a sum with it.
    ["3x150", 45000],
    ["3 × 150", 45000],
    ["2X12.50+500", 52500],
  ])("%s gives exactly %i paisa", (input, paisa) => {
    expect(parseAmount(input)).toEqual({ ok: true, paisa });
  });
  it.each([
    "",
    " ",
    "Rs",
    "0",
    "-1",
    "1-1",
    "999999999.999",
    "1000000000",
    "0.001",
    "1/0",
    "1e3",
    "1,25",
    "12,34,567",
    "1..2",
    "1a",
    "(1+2)",
    "2**3",
    "2+",
    "/2",
    "0.00",
    "Infinity",
    "NaN",
    "1 2",
    "x150",
    "3x",
    "3xx150",
  ])("rejects %s", (input) => {
    expect(parseAmount(input)).toEqual({ ok: false });
  });
});
describe("money display", () => {
  it("formats grouping, exact fractional digits, signs, and rupee prefix", () => {
    expect(formatMoney(125000000)).toBe("1,250,000");
    expect(formatMoney(-5050, { rs: true })).toBe("−Rs 50.50");
    expect(formatMoney(125050)).toBe("1,250.50");
    expect(formatMoney(1)).toBe("0.01");
    expect(formatMoney(100, { sign: true, rs: true })).toBe("+Rs 1");
    expect(formatMoney(0, { sign: true })).toBe("0");
  });
  it.each([1.1, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])(
    "rejects unsafe money %s",
    (value) => {
      expect(() => formatMoney(value)).toThrow(RangeError);
    },
  );
});

import { describe, expect, it } from "vitest";
import { formatQty, parseQty } from "../src/lib/qty";
import {
  averageValue,
  issueCost,
  numericDivide,
  round,
  safe,
  valueAt,
} from "../src/engine/math";
import { inputSchemas } from "../src/engine/types";
describe("integer quantities and exact cost maths", () => {
  it.each([
    ["2.5", 2500],
    ["-0.001", -1],
    ["0", 0],
    ["9999999.999", 9999999999],
    [" +2.050 ", 2050],
  ])("parses %s at the edge", (s, n) => expect(parseQty(s)).toBe(n));
  it.each([
    "2.0001",
    "1e3",
    "NaN",
    "Infinity",
    "",
    "1,000",
    "0.0000",
    "9007199254740992",
  ])("rejects %s", (s) => expect(() => parseQty(s)).toThrow());
  it.each([0, 1, -1, 2500, 9999999999, Number.MAX_SAFE_INTEGER])(
    "formats and round trips %s exactly",
    (q) => expect(parseQty(formatQty(q))).toBe(q),
  );
  it("rejects unsafe and fractional formatting and money", () => {
    for (const q of [NaN, Infinity, 0.1, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => formatQty(q)).toThrow();
      expect(() => safe(q)).toThrow();
    }
    expect(() => safe(9007199254740992n)).toThrow();
    expect(() => round(1n, 0n)).toThrow();
  });
  it("rounds positive and negative ties away from zero with large exact products", () => {
    expect(round(1n, 2n)).toBe(1n);
    expect(round(-1n, 2n)).toBe(-1n);
    expect(round(1n, -2n)).toBe(-1n);
    expect(valueAt(500, 1)).toBe(1);
    expect(valueAt(-500, 1)).toBe(-1);
    expect(valueAt(9999999999, 999999)).toBe(9999989999000);
  });
  it("matches weighted average, full liquidation, excess stock and negative fallback", () => {
    const s = {
      qtyMilli: 20000,
      value: 230000,
      lastValue: 130000,
      lastQtyMilli: 10000,
    };
    expect(issueCost(s, 15000)).toBe(172500);
    expect(issueCost({ ...s, qtyMilli: 5000, value: 57500 }, 5000)).toBe(57500);
    expect(issueCost(s, 25000)).toBe(287500);
    expect(issueCost({ ...s, qtyMilli: -1000, value: -13000 }, 1500)).toBe(
      19500,
    );
    expect(
      issueCost({ qtyMilli: 0, value: 0, lastValue: 0, lastQtyMilli: 0 }, 1000),
    ).toBe(0);
    expect(issueCost({ ...s, value: -1 }, 1000)).toBe(0);
  });
  it("preserves the 0 versus 1 paisa average and last-acquisition half-ties", () => {
    const s = { qtyMilli: 3000, value: 1, lastQtyMilli: 3000, lastValue: 1 };
    expect(averageValue(s, 1500)).toBe(1);
    expect(issueCost(s, 1500)).toBe(1);
    expect(averageValue({ ...s, qtyMilli: 0 }, 1500)).toBe(1);
  });
  it("matches PostgreSQL numeric division for report unit costs", () => {
    expect(numericDivide("1", "3.000")).toBe("0.33333333333333333333");
    expect(numericDivide("0", "3.000")).toBe("0.00000000000000000000");
    expect(numericDivide("1", "0.500")).toBe("2.0000000000000000");
    expect(numericDivide("230000", "20.000")).toBe("11500.000000000000");
  });
  it("input schemas admit free stock and signed adjustments, reject fractions and journal shape errors", () => {
    const id = "12345678-1234-4123-8123-123456789abc";
    expect(
      inputSchemas.purchase.safeParse({
        items: [{ item_id: id, qtyMilli: 1000, unit_cost: 0 }],
        money_account_id: id,
      }).success,
    ).toBe(true);
    expect(
      inputSchemas.stock_adjust.safeParse({ item_id: id, qtyMilli: -1 })
        .success,
    ).toBe(true);
    expect(
      inputSchemas.stock_adjust.safeParse({ item_id: id, qtyMilli: 0 }).success,
    ).toBe(false);
    expect(
      inputSchemas.sale.safeParse({
        items: [{ item_id: id, qtyMilli: 0.1, unit_price: 1 }],
      }).success,
    ).toBe(false);
    expect(inputSchemas.journal.safeParse({ lines: [] }).success).toBe(false);
    expect(inputSchemas.sale.safeParse({}).success).toBe(false);
    expect(
      inputSchemas.sale.safeParse({ amount: 1, person_id: id }).success,
    ).toBe(false);
    expect(
      inputSchemas.purchase.safeParse({
        items: [{ item_id: id, qtyMilli: 1000, unit_cost: 0 }],
      }).success,
    ).toBe(false);
    expect(
      inputSchemas.transfer.safeParse({
        amount: 1,
        from_account_id: id,
        to_account_id: id,
      }).success,
    ).toBe(false);
    expect(
      inputSchemas.journal.safeParse({
        lines: [
          { account_id: id, debit: 1, credit: 1 },
          { account_id: id, debit: 1, credit: 0 },
        ],
      }).success,
    ).toBe(false);
    expect(
      inputSchemas.journal.safeParse({
        lines: [
          { account_id: id, debit: 1, credit: 0 },
          { account_id: id, debit: 0, credit: 2 },
        ],
      }).success,
    ).toBe(false);
  });
});

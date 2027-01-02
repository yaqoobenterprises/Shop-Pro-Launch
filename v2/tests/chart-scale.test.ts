import { describe, expect, it } from "vitest";
import { niceScale } from "../src/ui/BarChart";
describe("chart axis ticks", () => {
  it("uses round rupee steps", () => {
    // Rs 8,050 peak, as on the Overview sample: ticks 0, 2,500 … 10,000, never 2,013 or 6,038.
    expect(niceScale(0, 805000).ticks).toEqual([0, 250000, 500000, 750000, 1000000]);
    expect(niceScale(0, 52675_00).ticks.every(t => t % 100 === 0)).toBe(true);
    expect(niceScale(0, 100).ticks).toEqual([0, 100]);
  });
  it("covers negative values (net mode) with zero on a tick", () => {
    const s = niceScale(-120000, 450000);
    expect(s.ticks).toContain(0);
    expect(s.min).toBeLessThanOrEqual(-120000);
    expect(s.max).toBeGreaterThanOrEqual(450000);
  });
});

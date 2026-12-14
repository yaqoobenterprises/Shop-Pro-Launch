import { describe, expect, it } from "vitest";
import { accountColorSlots } from "../src/lib/accountColors";
describe("account color slots", () => {
  it("assigns unique colors to five accounts regardless of display order", () => {
    const ids = ["cash", "ubl", "meezan", "jazz", "bank"];
    const slots = accountColorSlots(ids);
    expect(new Set(slots.values()).size).toBe(5);
    expect([...accountColorSlots([...ids].reverse())]).toEqual([...slots]);
  });
});

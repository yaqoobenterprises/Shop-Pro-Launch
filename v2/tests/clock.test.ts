// @vitest-environment jsdom
// The shared clock of the screen tests (tests/clock.ts): without it they pass only in the month of the sample shop.
import { afterEach, expect, it, vi } from "vitest";
import { businessDay } from "../src/data/projection";
import { sampleBook } from "../src/dev/daily-fixture";
import { businessToday } from "../src/ui/DateInput";
import { SHOP_NOW } from "./clock";
afterEach(() => {
  vi.useRealTimers();
});
it("screen tests open on the sample shop's own day, whatever today is", () => {
  expect([businessToday(), businessDay("Asia/Karachi")]).toEqual([
    sampleBook(true).today,
    sampleBook(true).today,
  ]);
  expect(Date.now() - Date.parse(SHOP_NOW)).toBeLessThan(60000);
});
it("the clock keeps ticking, and comes back after a test that moved it", async () => {
  const before = Date.now();
  await new Promise(resolve => setTimeout(resolve, 20));
  expect(Date.now()).toBeGreaterThan(before);
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-02-03T04:00:00Z") });
  expect(businessToday()).toBe("2027-02-03");
  vi.useRealTimers();
  expect(businessToday()).toBe("2026-12-20");
  expect(new Date("2027-02-03T04:00:00Z").toISOString()).toBe("2027-02-03T04:00:00.000Z");
});

import { describe, expect, it } from "vitest";
import { sampleBook } from "../src/dev/daily-fixture";
import { receiptOf } from "../src/app/daily/EntryReceipt";
import { entryTime } from "../src/app/daily/shared";

describe("entry receipt", () => {
  it("shows the business, how it was paid, one line per entry and the exact total", () => {
    const b = sampleBook();
    for (const e of [...b.entries.values()].filter(e => !e.deleted_at && e.kind !== "close")) {
      const r = receiptOf(b, e);
      expect(r.business).toBe(b.organization.name);
      expect(r.total).toBe(e.amount);
      expect(r.lines.length).toBeGreaterThan(0);
      if (!Array.isArray((e.input as { items?: unknown }).items))
        expect(r.lines).toEqual([{ label: expect.any(String), amount: e.amount }]);
    }
    const credit = [...b.entries.values()].find(
      e =>
        e.kind === "sale" &&
        e.person_ids.length &&
        !(e.input as { money_account_id?: string }).money_account_id,
    )!;
    expect(receiptOf(b, credit).via).toBe("On account");
    const cash = [...b.entries.values()].find(
      e =>
        e.kind === "sale" &&
        (e.input as { money_account_id?: string }).money_account_id === b.roleAccount("cash").id,
    )!;
    expect(receiptOf(b, cash).via).toBe("Cash in hand");
  });
  it("item entries show each line's quantity and value, adding up to the total", () => {
    const b = sampleBook();
    const withItems = [...b.entries.values()].filter(
      e => !e.deleted_at && Array.isArray((e.input as { items?: unknown }).items),
    );
    expect(withItems.length).toBeGreaterThan(0);
    for (const e of withItems) {
      const r = receiptOf(b, e);
      for (const l of r.lines) {
        expect(Number.isSafeInteger(l.amount)).toBe(true);
        expect(l.detail).toMatch(/^\d[\d,.]* \S+ × \d/);
      }
      expect(r.lines.reduce((n, l) => n + l.amount, 0)).toBe(e.amount);
    }
  });
  it("a note that only repeats the title is not printed again", () => {
    const b = sampleBook(),
      e = [...b.entries.values()].find(e => e.kind === "sale")!;
    expect(receiptOf(b, { ...e, memo: receiptOf(b, e).lines[0]!.label }).memo).toBe("");
    expect(receiptOf(b, { ...e, memo: "Bill 42" }).memo).toBe("Bill 42");
  });
  it("shows the time only for entries recorded on their own date, in Karachi time", () => {
    const b = sampleBook(),
      e = [...b.entries.values()][0]!;
    expect(entryTime({ ...e, date: "2026-12-20", created_at: "2026-12-20T10:30:00Z" })).toBe("3:30 pm");
    // Recorded on 21 Dec for a sale dated 20 Sep (back-dated or imported): no clock time.
    expect(entryTime({ ...e, date: "2026-09-20", created_at: "2026-12-21T08:00:00Z" })).toBe("");
    // 20:30 UTC on 20 Dec is already 21 Dec in Karachi.
    expect(entryTime({ ...e, date: "2026-12-20", created_at: "2026-12-20T20:30:00Z" })).toBe("");
  });
});

describe("entry history wording", () => {
  it("names what an edit changed, in the owner's words", async () => {
    const { historyChanges } = await import("../src/app/daily/EntryReceipt");
    const before = { amount: 50000, date: "2026-12-20", memo: "", input: { a: 1 } };
    expect(historyChanges(before, { ...before, amount: "60000", memo: "Bill 7" })).toEqual([
      "Amount Rs 500 → Rs 600",
      "Note “none” → “Bill 7”",
    ]);
    expect(historyChanges(before, { ...before, date: "2026-12-21" })).toEqual([
      "Date 20 Dec 2026 → 21 Dec 2026",
    ]);
    expect(historyChanges(before, { ...before, input: { a: 2 } })).toEqual(["Account or details changed"]);
    expect(historyChanges(null, before)).toEqual([]);
  });
});

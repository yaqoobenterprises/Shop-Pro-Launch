import { describe, expect, it } from "vitest";
import { previewPaperRegister } from "../src/lib/paperRegisterCsv";

describe("paper register CSV validation", () => {
  it("retains quoted commas, quotes, multiline text and integer paisa", () => {
    const source = 'Date,Description,Amount,Type\r\n2026-01-10,"Paper, ""white""\nsheet",-12.05,expense';
    expect(previewPaperRegister(source,"2026-01-10",[])).toEqual([{
      rowNumber: 2, row: { date: "2026-01-10", description: 'Paper, "white"\nsheet', amountPaisa: 1205, type: "expense" },
    }]);
  });

  it.each([
    "2026-02-30,Sale,1",
    "2026-12-31,Sale,1",
    "2026-01-10,Sale,1.009",
    "2026-01-10,Sale,-1,income",
    "2026-01-10,,1",
    "2026-01-10,Sale,0",
  ])("reports a rejected source row without posting %s", row => {
    expect(previewPaperRegister(row,"2026-02-01",[])[0]).toMatchObject({ rowNumber: 1, error: expect.any(String) });
  });

  it("reports malformed input without silently discarding rows", () => {
    expect(() => previewPaperRegister('2026-01-10,"Sale,1',"2026-02-01",[])).toThrow("closing quote");
  });
});

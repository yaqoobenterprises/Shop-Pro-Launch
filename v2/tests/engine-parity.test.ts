import { describe, expect, it } from "vitest";
import { fixture, rpc, report, uid, type Fixture } from "./fixture";
import { engineRows } from "./engine-fixture";
import { Book, type KnownPosition } from "../src/engine/book";
import type { Entry, EntryKind, Line } from "../src/engine/types";
import { inputFromSql } from "../src/engine/validation";
import * as reports from "../src/engine/reports";
import { runScenario } from "./engine-scenario";

const known = (e: Entry): KnownPosition => ({
  no: e.no!,
  created_at: e.created_at,
});
const lineKey = (l: Line) =>
  JSON.stringify([
    l.account_id,
    l.person_id,
    l.item_id,
    l.qtyMilli,
    l.debit,
    l.credit,
  ]);
async function assertBooks(f: Fixture, book: Book) {
  const sqlReport = async (name: string, ...args: unknown[]) =>
    (await report(f.db, name, f.org, ...args)).map((row) =>
      Object.fromEntries(
        Object.entries(row).map(([k, v]) => [
          k,
          v instanceof Date ? v.toISOString().slice(0, 10) : v,
        ]),
      ),
    );
  const dbRows = await engineRows(f, true, true);
  for (const e of dbRows.entries!) {
    expect(book.entries.get(e.id)?.amount, `amount ${e.kind} ${e.id}`).toBe(
      e.amount,
    );
    expect(book.entries.get(e.id)?.edit_version).toBe(e.edit_version);
    expect(Boolean(book.entries.get(e.id)?.deleted_at)).toBe(
      Boolean(e.deleted_at),
    );
    expect(
      (book.lines.get(e.id) ?? []).map(lineKey).sort(),
      `${e.kind} ${e.id}`,
    ).toEqual(
      dbRows
        .lines!.filter((l) => l.entry_id === e.id)
        .map(lineKey)
        .sort(),
    );
  }
  expect(book.entries.size).toBe(dbRows.entries!.length);
  for (const to of ["2020-02-15", "2020-03-31", "2020-06-30"]) {
    const from = "2020-02-01";
    expect(reports.accountBalances(book, to)).toEqual(
      await report(f.db, "account_balances", f.org, to),
    );
    expect(reports.personBalances(book, to)).toEqual(
      await report(f.db, "person_balances", f.org, to),
    );
    expect(reports.profitAndLoss(book, from, to)).toEqual(
      await report(f.db, "profit_and_loss", f.org, from, to),
    );
    for (const role of ["receivable", "payable"])
      expect(reports.ageing(book, role, to)).toEqual(
        await report(f.db, "ageing", f.org, role, to),
      );
    expect(reports.stockOnHand(book, to)).toEqual(
      await report(f.db, "stock_on_hand", f.org, to),
    );
    for (const a of book.accounts.values())
      expect(reports.ledger(book, a.id, null, from, to)).toEqual(
        await sqlReport("ledger", a.id, null, from, to),
      );
    for (const p of book.people.values())
      expect(reports.ledger(book, null, p.id, from, to)).toEqual(
        await sqlReport("ledger", null, p.id, from, to),
      );
    for (const i of book.items.values())
      expect(reports.stockCard(book, i.id, from, to)).toEqual(
        await sqlReport("stock_card", i.id, from, to),
      );
  }
}
describe("SQL / TypeScript accounting parity", () => {
  it.each([17, 413, 20261220])(
    "replays 400 real RPC operations, seed %s",
    async (seed) => {
      const f = await fixture();
      try {
        await runScenario(f, seed, assertBooks);
      } finally {
        await f.db.close();
      }
    },
    180000,
  );

  it("migration 0007 fixes exact average and last-acquisition rounding through real RPCs", async () => {
    const f = await fixture();
    try {
      const rows = await engineRows(f),
        book = new Book(rows, { today: "2020-12-31" });
      const post = async (kind: EntryKind, input: unknown) => {
        const draft = { id: uid(), kind, input, date: "2020-01-10" };
        const e = await rpc<Entry>(f.db, "post_entry", f.org, draft);
        const local = book.post(
          { ...draft, input: inputFromSql(input) },
          known(e),
        );
        expect(local.amount).toBe(e.amount);
        return e;
      };
      await post("opening", { item_id: f.item, qty: 0.5, unit_cost: 1 });
      await post("stock_adjust", { item_id: f.item, qty: 2.5, unit_cost: 0 });
      expect(
        (await post("stock_adjust", { item_id: f.item, qty: 1.5 })).amount,
      ).toBe(1);
      // Reset to the 1/3 cost using a second item for an independent issue tie.
      const item = await rpc(f.db, "save_item", f.org, {
        id: uid(),
        name: "Rational",
        income_account_id: f.byCode[4010],
      });
      book.items.set(item.id, item);
      await post("opening", { item_id: item.id, qty: 0.5, unit_cost: 1 });
      await post("stock_adjust", { item_id: item.id, qty: 2.5, unit_cost: 0 });
      const e = await post("stock_adjust", { item_id: item.id, qty: -1.5 });
      expect(e.amount).toBe(1);
      await post("stock_adjust", { item_id: item.id, qty: -1.5 }); // Full liquidation: zero value, last acquisition remains 1 / 0.5.
      // Audit A3 (batch 1): stock can no longer go below zero, in SQL or in the engine.
      const below = { id: uid(), kind: "stock_adjust" as EntryKind, input: { item_id: item.id, qty: -0.5 }, date: "2020-01-10" };
      await expect(rpc(f.db, "post_entry", f.org, below)).rejects.toThrow(/Only 0 Rational in stock/);
      expect(() => book.post({ ...below, input: inputFromSql(below.input) })).toThrow(/Only 0 Rational in stock/);
      const last = await rpc(f.db, "save_item", f.org, {
        id: uid(),
        name: "Last cost rational",
        income_account_id: f.byCode[4010],
      });
      book.items.set(last.id, last);
      await post("opening", { item_id: last.id, qty: 1.5, unit_cost: 1 });
      await post("stock_adjust", { item_id: last.id, qty: -1.5 });
      // With stock at zero, a positive adjustment without a cost uses the last acquisition cost (2 / 1.5).
      expect(
        (await post("stock_adjust", { item_id: last.id, qty: 1.5 })).amount,
      ).toBe(2);
      expect(
        (
          await f.db.query(
            "select round(1.5 * (1::numeric / 3)) old, round(1.5 * 1::numeric / 3) exact",
          )
        ).rows,
      ).toEqual([{ old: "0", exact: "1" }]);
      await assertBooks(f, book);
    } finally {
      await f.db.close();
    }
  });
});

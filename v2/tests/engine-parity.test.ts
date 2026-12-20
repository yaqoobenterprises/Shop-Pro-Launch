import { describe, expect, it } from "vitest";
import { fixture, rpc, report, uid, type Fixture } from "./fixture";
import { engineRows } from "./engine-fixture";
import { Book, type KnownPosition } from "../src/engine/book";
import type { Draft, Entry, EntryKind, Line } from "../src/engine/types";
import { inputFromSql } from "../src/engine/validation";
import * as reports from "../src/engine/reports";

type Op =
  | { type: "post"; draft: Draft; known: KnownPosition }
  | { type: "rejected"; draft: Draft; code: string; message: string }
  | { type: "update"; id: string; date: string; input: unknown }
  | { type: "remove" | "restore"; id: string }
  | { type: "close"; date: string; id: string; known: KnownPosition }
  | { type: "reopen" };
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
function random(seed: number) {
  let s = seed;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

describe("SQL / TypeScript accounting parity", () => {
  it.each([17, 413, 20261220])(
    "replays 400 real RPC operations, seed %s",
    async (seed) => {
      const f = await fixture();
      try {
        const customer2 = await rpc(f.db, "save_person", f.org, {
          id: uid(),
          kind: "customer",
          name: "Second customer",
        });
        const item2 = await rpc(f.db, "save_item", f.org, {
          id: uid(),
          name: "Second item",
          income_account_id: f.byCode[4020],
        });
        const rows = await engineRows(f),
          ops: Op[] = [],
          rng = random(seed),
          saved: Entry[] = [];
        const post = async (kind: EntryKind, input: unknown, date: string) => {
          const draft = { id: uid(), kind, date, input };
          try {
            const e = await rpc<Entry>(f.db, "post_entry", f.org, draft);
            saved.push(e);
            ops.push({
              type: "post",
              draft: { ...draft, input: inputFromSql(input) },
              known: known(e),
            });
            return e;
          } catch (error) {
            const e = error as { hint: string; message: string };
            expect(e.hint).toBe("amount");
            ops.push({
              type: "rejected",
              draft: { ...draft, input: inputFromSql(input) },
              code: e.hint,
              message: e.message,
            });
          }
        };
        const c = f.people.customer!,
          s = f.people.supplier!,
          lender = f.people.lender!,
          cash = f.byRole.cash!,
          income = f.byCode[4010]!,
          bank = f.byCode[1010]!;
        for (let n = 0; n < 400; n++) {
          if (n === 200 || n === 390) {
            const e = await rpc<Entry>(
              f.db,
              "close_books",
              f.org,
              "2020-03-31",
              uid(),
            );
            ops.push({
              type: "close",
              date: e.date,
              id: e.id,
              known: known(e),
            });
            continue;
          }
          if (n === 201) {
            await rpc(f.db, "reopen_books", f.org, uid());
            ops.push({ type: "reopen" });
            continue;
          }
          if ([70, 140, 280].includes(n)) {
            const e = saved.find((e) => e.kind === "sale")!;
            const input = {
              items: [{ item_id: item2.id, qty: 1.125, unit_price: 301 }],
              person_id: customer2.id,
            };
            await f.edit(e, {
              date: n === 70 ? "2020-02-01" : "2020-01-09",
              input,
            });
            ops.push({
              type: "update",
              id: e.id,
              date: n === 70 ? "2020-02-01" : "2020-01-09",
              input: inputFromSql(input),
            });
            continue;
          }
          if (n === 100 || n === 300) {
            const e = saved.find((e) => e.kind === "purchase")!;
            const current = await f.get(e.id);
            await rpc(
              f.db,
              "delete_entry",
              f.org,
              e.id,
              current.version,
              uid(),
            );
            ops.push({ type: "remove", id: e.id });
            continue;
          }
          if (n === 101 || n === 301) {
            const e = saved.find((e) => e.kind === "purchase")!;
            await rpc(f.db, "restore_entry", f.org, e.id, uid());
            ops.push({ type: "restore", id: e.id });
            continue;
          }
          const date =
            n > 390
              ? "2020-06-15"
              : n < 14
                ? "2020-01-10"
                : `2020-${String(1 + Math.floor(rng() * 6)).padStart(2, "0")}-${String(10 + Math.floor(rng() * 15)).padStart(2, "0")}`;
          const amount = 1 + Math.floor(rng() * 9000),
            q = [0.125, 0.5, 1, 2.375][Math.floor(rng() * 4)]!,
            item = rng() < 0.5 ? f.item : item2.id;
          const k = n < 14 ? n : Math.floor(rng() * 14);
          switch (k) {
            case 0:
              await post(
                "sale",
                {
                  items: [{ item_id: item, qty: q, unit_price: amount }],
                  person_id: c,
                },
                date,
              );
              break;
            case 1:
              await post(
                "purchase",
                {
                  items: [{ item_id: item, qty: q, unit_cost: amount }],
                  person_id: s,
                },
                date,
              );
              break;
            case 2:
              await post(
                "expense",
                { amount, expense_account_id: f.byCode[5020], person_id: s },
                date,
              );
              break;
            case 3:
              await post(
                "receive",
                { amount, money_account_id: cash, person_id: c },
                date,
              );
              break;
            case 4:
              await post(
                "pay",
                { amount, money_account_id: cash, person_id: s },
                date,
              );
              break;
            case 5:
              await post(
                "transfer",
                { amount, from_account_id: cash, to_account_id: bank },
                date,
              );
              break;
            case 6:
              await post("owner_in", { amount, money_account_id: cash }, date);
              break;
            case 7:
              await post("owner_out", { amount, money_account_id: cash }, date);
              break;
            case 8:
              await post(
                "loan_in",
                {
                  amount: 100000000,
                  money_account_id: cash,
                  person_id: lender,
                },
                n > 390 ? date : "2020-01-01",
              );
              break;
            case 9:
              await post(
                "loan_out",
                { amount, money_account_id: cash, person_id: lender },
                date,
              );
              break;
            case 10:
              await post(
                "stock_adjust",
                { item_id: item, qty: rng() < 0.5 ? -q : q },
                date,
              );
              break;
            case 11:
              await post(
                "opening",
                { item_id: item, qty: q, unit_cost: amount },
                date,
              );
              break;
            case 12:
              await post(
                "journal",
                {
                  lines: [
                    {
                      account_id: f.byRole.receivable,
                      person_id: c,
                      debit: amount,
                      credit: 0,
                    },
                    { account_id: income, debit: 0, credit: amount },
                  ],
                },
                date,
              );
              break;
            default:
              await post("opening", { account_id: cash, amount }, date);
          }
        }
        expect(ops).toHaveLength(400);
        const book = new Book(rows, { today: "2020-12-31" });
        for (const op of ops)
          switch (op.type) {
            case "post":
              book.post(op.draft, op.known);
              break;
            case "rejected":
              expect(() => book.post(op.draft)).toThrow(
                expect.objectContaining({ code: op.code, message: op.message }),
              );
              break;
            case "update":
              book.update(op.id, { date: op.date, input: op.input });
              break;
            case "remove":
              book.remove(op.id);
              break;
            case "restore":
              book.restore(op.id);
              break;
            case "close":
              book.close(op.date, op.id, op.known);
              break;
            case "reopen":
              book.reopen();
              break;
          }
        await assertBooks(f, book);
        // Independently rebuild the final synced inputs, without consuming SQL lines.
        const final = await engineRows(f, true);
        await assertBooks(f, new Book(final, { today: "2020-12-31" }));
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
      await post("stock_adjust", { item_id: item.id, qty: -0.5 });
      const last = await rpc(f.db, "save_item", f.org, {
        id: uid(),
        name: "Last cost rational",
        income_account_id: f.byCode[4010],
      });
      book.items.set(last.id, last);
      await post("opening", { item_id: last.id, qty: 1.5, unit_cost: 1 });
      await post("stock_adjust", { item_id: last.id, qty: -1.5 });
      expect(
        (await post("stock_adjust", { item_id: last.id, qty: -0.375 })).amount,
      ).toBe(1);
      expect(
        (await post("stock_adjust", { item_id: last.id, qty: 0.375 })).amount,
      ).toBe(1);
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

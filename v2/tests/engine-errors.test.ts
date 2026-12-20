import { expect, it } from "vitest";
import { fixture, rpc, uid } from "./fixture";
import { engineRows } from "./engine-fixture";
import { Book } from "../src/engine/book";
import { EngineError, type Draft, type Entry } from "../src/engine/types";
import { inputFromSql } from "../src/engine/validation";

it("matches code AND message for every posting validation branch, and rolls back failures", async () => {
  const f = await fixture();
  try {
    const archivedPerson = await rpc(f.db, "save_person", f.org, {
      id: uid(),
      name: "Archived customer",
      kind: "customer",
      archived: true,
    });
    const archivedItem = await rpc(f.db, "save_item", f.org, {
      id: uid(),
      name: "Archived item",
      income_account_id: f.byCode[4010],
      archived: true,
    });
    const archivedAccount = await rpc(f.db, "save_account", f.org, {
      id: uid(),
      name: "Archived expense",
      type: "expense",
      archived: true,
    });
    const archivedIncome = await rpc(f.db, "save_account", f.org, {
      id: uid(),
      name: "Archived income",
      type: "income",
    });
    const archivedIncomeItem = await rpc(f.db, "save_item", f.org, {
      id: uid(),
      name: "Hidden income item",
      income_account_id: archivedIncome.id,
    });
    await rpc(f.db, "save_account", f.org, {
      id: archivedIncome.id,
      archived: true,
    });
    const book = new Book(await engineRows(f), { today: "2020-12-31" });
    const cash = f.byRole.cash!,
      customer = f.people.customer!,
      receivable = f.byRole.receivable!,
      income = f.byCode[4010]!;
    const base = {
      kind: "owner_in",
      date: "2020-06-15",
      input: { amount: 1, money_account_id: cash },
    };
    const cases: { label: string; patch: Record<string, unknown> }[] = [
      { label: "missing request id", patch: { id: null } },
      { label: "malformed request id", patch: { id: "bad" } },
      { label: "unknown kind", patch: { kind: "bad" } },
      { label: "close is not a draft", patch: { kind: "close" } },
      { label: "missing date", patch: { date: null } },
      { label: "invalid calendar date", patch: { date: "2020-02-30" } },
      { label: "date before 2000", patch: { date: "1999-12-31" } },
      { label: "future date", patch: { date: "9999-01-01" } },
      { label: "memo limit", patch: { memo: "a".repeat(201) } },
      { label: "device limit", patch: { device_id: "a".repeat(65) } },
      { label: "null input", patch: { input: null } },
      { label: "array input", patch: { input: [] } },
      {
        label: "malformed money UUID",
        patch: { input: { amount: 1, money_account_id: "bad" } },
      },
      {
        label: "not a money account",
        patch: { input: { amount: 1, money_account_id: income } },
      },
      { label: "missing money account", patch: { input: { amount: 1 } } },
      ...[null, "1", 0, -1, 1.5, 100000000000].map((amount) => ({
        label: `invalid money ${amount}`,
        patch: { input: { amount, money_account_id: cash } },
      })),
      {
        label: "archived account",
        patch: {
          kind: "expense",
          input: {
            amount: 1,
            expense_account_id: archivedAccount.id,
            money_account_id: cash,
          },
        },
      },
      {
        label: "archived person",
        patch: {
          kind: "sale",
          input: {
            amount: 1,
            income_account_id: income,
            person_id: archivedPerson.id,
          },
        },
      },
      {
        label: "archived item",
        patch: {
          kind: "purchase",
          input: {
            items: [{ item_id: archivedItem.id, qty: 1, unit_cost: 1 }],
            money_account_id: cash,
          },
        },
      },
      {
        label: "archived item income",
        patch: {
          kind: "sale",
          input: {
            items: [{ item_id: archivedIncomeItem.id, qty: 1, unit_price: 1 }],
            money_account_id: cash,
          },
        },
      },
      {
        label: "foreign person",
        patch: {
          input: {
            amount: 1,
            money_account_id: cash,
            person_id: f.foreignPerson.id,
          },
        },
      },
      {
        label: "wrong person kind",
        patch: {
          kind: "receive",
          input: {
            amount: 1,
            money_account_id: cash,
            person_id: f.people.supplier,
          },
        },
      },
      {
        label: "credit sale needs customer",
        patch: {
          kind: "sale",
          input: { amount: 1, income_account_id: income },
        },
      },
      {
        label: "purchase needs supplier",
        patch: {
          kind: "purchase",
          input: { items: [{ item_id: f.item, qty: 1, unit_cost: 1 }] },
        },
      },
      {
        label: "items must be array",
        patch: { kind: "sale", input: { items: {} } },
      },
      {
        label: "purchase requires items",
        patch: { kind: "purchase", input: {} },
      },
      {
        label: "purchase needs at least one item",
        patch: { kind: "purchase", input: { items: [] } },
      },
      {
        label: "foreign item",
        patch: {
          kind: "purchase",
          input: {
            items: [{ item_id: f.foreignItem.id, qty: 1, unit_cost: 1 }],
          },
        },
      },
      ...[null, "1", 0, -1, 0.0001, 10000000].map((qty) => ({
        label: `invalid quantity ${qty}`,
        patch: {
          kind: "purchase",
          input: {
            items: [{ item_id: f.item, qty, unit_cost: 1 }],
            money_account_id: cash,
          },
        },
      })),
      {
        label: "negative price",
        patch: {
          kind: "sale",
          input: {
            items: [{ item_id: f.item, qty: 1, unit_price: -1 }],
            money_account_id: cash,
          },
        },
      },
      {
        label: "item total overflow",
        patch: {
          kind: "sale",
          input: {
            items: [{ item_id: f.item, qty: 2, unit_price: 99999999999 }],
            money_account_id: cash,
          },
        },
      },
      {
        label: "BigInt product overflow",
        patch: {
          kind: "sale",
          input: {
            items: [
              { item_id: f.item, qty: 9999999.999, unit_price: 99999999999 },
            ],
            money_account_id: cash,
          },
        },
      },
      {
        label: "combined total overflow",
        patch: {
          kind: "sale",
          input: {
            items: [{ item_id: f.item, qty: 1, unit_price: 99999999999 }],
            amount: 1,
            income_account_id: income,
            money_account_id: cash,
          },
        },
      },
      { label: "empty sale", patch: { kind: "sale", input: {} } },
      {
        label: "free sale",
        patch: {
          kind: "sale",
          input: {
            items: [{ item_id: f.item, qty: 1, unit_price: 0 }],
            money_account_id: cash,
          },
        },
      },
      {
        label: "wrong income account",
        patch: {
          kind: "sale",
          input: { amount: 1, income_account_id: cash, money_account_id: cash },
        },
      },
      {
        label: "system expense account",
        patch: {
          kind: "expense",
          input: {
            amount: 1,
            expense_account_id: f.byRole.cogs,
            money_account_id: cash,
          },
        },
      },
      {
        label: "same transfer accounts",
        patch: {
          kind: "transfer",
          input: { amount: 1, from_account_id: cash, to_account_id: cash },
        },
      },
      {
        label: "opening stock requires cost",
        patch: { kind: "opening", input: { item_id: f.item, qty: 1 } },
      },
      {
        label: "opening income forbidden",
        patch: { kind: "opening", input: { account_id: income, amount: 1 } },
      },
      {
        label: "opening capital forbidden",
        patch: {
          kind: "opening",
          input: { account_id: f.byRole.capital, amount: 1 },
        },
      },
      {
        label: "opening side",
        patch: {
          kind: "opening",
          input: { account_id: cash, amount: 1, side: "other" },
        },
      },
      {
        label: "control account requires person",
        patch: {
          kind: "opening",
          input: { account_id: receivable, amount: 1 },
        },
      },
      {
        label: "ordinary account forbids person",
        patch: {
          kind: "opening",
          input: { account_id: cash, person_id: customer, amount: 1 },
        },
      },
      ...[undefined, {}, [], Array(61).fill({})].map((lines) => ({
        label: `invalid journal lines ${JSON.stringify(lines)?.slice(0, 25)}`,
        patch: { kind: "journal", input: { lines } },
      })),
      {
        label: "journal inventory forbidden",
        patch: {
          kind: "journal",
          input: {
            lines: [
              { account_id: f.byRole.inventory, debit: 1, credit: 0 },
              { account_id: cash, debit: 0, credit: 1 },
            ],
          },
        },
      },
      {
        label: "unknown account",
        patch: {
          kind: "journal",
          input: {
            lines: [
              { account_id: uid(), debit: 1, credit: 0 },
              { account_id: cash, debit: 0, credit: 1 },
            ],
          },
        },
      },
      ...[
        [0, 0],
        [1, 1],
      ].map(([debit, credit]) => ({
        label: `journal side ${debit}/${credit}`,
        patch: {
          kind: "journal",
          input: {
            lines: [
              { account_id: cash, debit, credit },
              { account_id: income, debit: 0, credit: 1 },
            ],
          },
        },
      })),
      {
        label: "unbalanced journal",
        patch: {
          kind: "journal",
          input: {
            lines: [
              { account_id: cash, debit: 1002, credit: 0 },
              { account_id: income, debit: 0, credit: 1 },
            ],
          },
        },
      },
      {
        label: "control running balance",
        patch: {
          kind: "journal",
          input: {
            lines: [
              { account_id: cash, debit: 1, credit: 0 },
              {
                account_id: receivable,
                person_id: customer,
                debit: 0,
                credit: 1,
              },
            ],
          },
        },
      },
    ];
    const compareError = async (
      draft: Record<string, unknown>,
      label: string,
    ) => {
      let sql: { hint?: string; message?: string } | undefined,
        ts: EngineError | undefined;
      const before = structuredClone([...book.entries]),
        beforeLines = structuredClone([...book.lines]);
      try {
        await rpc(f.db, "post_entry", f.org, draft);
      } catch (e) {
        sql = e as typeof sql;
      }
      try {
        book.post({
          ...draft,
          input: inputFromSql(draft.input),
        } as unknown as Draft);
      } catch (e) {
        ts = e as EngineError;
      }
      expect(sql, label).toBeDefined();
      expect(ts, label).toBeInstanceOf(EngineError);
      expect({ code: ts?.code, message: ts?.message }, label).toEqual({
        code: sql?.hint,
        message: sql?.message,
      });
      expect([...book.entries], label).toEqual(before);
      expect([...book.lines], label).toEqual(beforeLines);
    };
    for (const c of cases)
      await compareError({ id: uid(), ...base, ...c.patch }, c.label);
    const draft = { id: uid(), ...base } as Draft;
    const e = await rpc<Entry>(f.db, "post_entry", f.org, draft);
    book.post(draft, { no: e.no!, created_at: e.created_at });
    await compareError(
      { ...draft, memo: "Different" },
      "idempotency changed payload",
    );
    expect(book.post(draft).amount).toBe(1);
    expect((await rpc<Entry>(f.db, "post_entry", f.org, draft)).amount).toBe(1);
    const close = await rpc<Entry>(
      f.db,
      "close_books",
      f.org,
      "2020-03-31",
      uid(),
    );
    book.close(close.date, close.id, {
      no: close.no!,
      created_at: close.created_at,
    });
    await compareError({ ...base, id: close.id }, "existing closing entry id");
    await compareError(
      { ...base, id: uid(), date: "2020-03-31" },
      "closed date",
    );
    expect(cases.length).toBeGreaterThanOrEqual(25);
    console.info(
      `${cases.length + 3} invalid drafts match SQL code and message exactly`,
    );
  } finally {
    await f.db.close();
  }
}, 120000);

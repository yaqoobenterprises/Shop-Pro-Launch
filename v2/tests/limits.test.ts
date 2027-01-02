// The limits on one entry as the app knows them, against the server's own (tests/fast-books.test.ts has the server's).
import "fake-indexeddb/auto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { engineRows } from "./engine-fixture";
import { fixture, uid, type Fixture } from "./fixture";
import { BookStore } from "../src/data/book-store";
import { checkSize, MAX_BYTES } from "../src/data/limits";
import { openLocalStore } from "../src/data/store";
import { Status } from "../src/data/status";
import type { LocalState, OutboxItem } from "../src/data/types";
import type { Draft } from "../src/engine/types";

let f: Fixture;
beforeAll(async () => {
  f = await fixture();
  await f.db.exec("reset role");
});
afterAll(async () => {
  await f?.db.close();
});
const size = async (input: unknown) =>
  (await f.db.query<{ n: number }>("select octet_length($1::jsonb::text) n", [JSON.stringify(input)]))
    .rows[0]!.n;
const code = (check: () => void) => {
  try {
    check();
  } catch (e) {
    return (e as { code: string }).code;
  }
};

it("counts the bytes of the details exactly as the server does", async () => {
  const kinds: Record<string, unknown>[] = [
    {},
    { a: [], b: {}, c: null, d: true, e: -12.5, text: 'quote " and \\ and\nline' },
    { person: "زاہد", name: "Café ✓", items: [{ qty: 1.25, unit_price: 100 }, { qty: 3 }, 4, [1, 2, [3]]] },
  ];
  for (const kind of kinds) {
    // Filled up to the limit, one more byte is refused by both.
    const full = { ...kind, fill: "" };
    full.fill = "x".repeat(MAX_BYTES - (await size(full)));
    expect(await size(full)).toBe(MAX_BYTES);
    expect(code(() => checkSize(full))).toBeUndefined();
    const over = { ...full, fill: `${full.fill}x` };
    expect(code(() => checkSize(over))).toBe("too_large");
    await expect(
      f.db.query("select private.check_size($1::jsonb)", [JSON.stringify(over)]),
    ).rejects.toMatchObject({ hint: "too_large" });
    // Saved before there was a limit: it may stay as large, not grow.
    expect(code(() => checkSize(over, over))).toBeUndefined();
    expect(code(() => checkSize({ ...over, fill: `${over.fill}x` }, over))).toBe("too_large");
  }
});

it("an entry over a limit is not even kept on the device, new or changed", async () => {
  const rows = await engineRows(f),
    store = await openLocalStore(f.userA, f.org, `limits-${uid()}`);
  await store.update(s => {
    s.organizations = [rows.organization];
    s.accounts = rows.accounts;
    s.people = rows.people;
    s.items = rows.items;
  });
  const book = new BookStore(store);
  const buy = (n: number): Draft => ({
    id: uid(),
    kind: "purchase",
    date: "2020-06-15",
    input: {
      items: Array.from({ length: n }, () => ({ item_id: f.item, qtyMilli: 1000, unit_cost: 100 })),
      money_account_id: f.byRole.cash!,
    },
  });
  const refused = {
    code: "too_many_items",
    message: "One entry can have up to 200 items. Split it into two",
  };
  await expect(book.post(buy(201))).rejects.toMatchObject(refused);
  expect(store.getSnapshot().outbox).toEqual([]);
  const full = buy(200);
  await book.post(full);
  const { date, input } = buy(201);
  await expect(book.update(full.id, { date, input })).rejects.toMatchObject(refused);
  expect(store.getSnapshot().outbox).toHaveLength(1);
  book.dispose();
  store.close();
});

it("the status names a change that the server may have to work out later entries for", () => {
  const sending = (fn: OutboxItem["fn"], date?: string) => {
    const status = new Status();
    status.update(
      {
        outbox: [
          {
            op_id: "op",
            fn,
            args: { p: { date } },
            created_at: "2026-12-20T05:00:00.000Z",
            status: "sending",
            attempts: 1,
          },
        ],
      } as unknown as LocalState,
      true,
      true,
      true,
    );
    return status.getSnapshot().reworking;
  };
  expect(sending("update_entry", "2026-12-20")).toBe("op");
  expect(sending("delete_entry")).toBe("op");
  expect(sending("post_entry", "2026-12-19")).toBe("op");
  expect(sending("post_entry", "2026-12-20")).toBeUndefined();
  expect(sending("save_person")).toBeUndefined();
});

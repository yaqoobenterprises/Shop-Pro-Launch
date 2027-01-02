import "fake-indexeddb/auto";
import { afterEach, expect, it } from "vitest";
import { BookStore, applyPage } from "../src/data/book-store";
import { openLocalStore } from "../src/data/store";
import { Sync } from "../src/data/sync";
import { bookPage, sampleBook } from "../src/dev/daily-fixture";
import { inputFromSql, object } from "../src/engine/validation";
import type { Draft } from "../src/engine/types";
import type { Transport } from "../src/data/types";
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const fn of cleanups.splice(0).reverse()) fn();
});

it.each([
  ["PostgREST JWT expired", { status: 401, code: "PGRST301", message: "JWT expired" }],
  ["plain 401", { status: 401, message: "Unauthorized" }],
])(
  "an expired sign-in (%s) keeps the entry queued, then sends it once the session renews",
  async (_, failure) => {
    const remote = sampleBook(true),
      local = await openLocalStore(
        crypto.randomUUID(),
        remote.organization.id,
        `auth-${crypto.randomUUID()}`,
      );
    cleanups.push(() => local.close());
    await local.update(s => applyPage(s, bookPage(remote)));
    const store = new BookStore(
      local,
      () => {},
      () => false,
    );
    cleanups.push(() => store.dispose());
    const income = [...remote.accounts.values()].find(a => a.code === 4010)!.id,
      id = crypto.randomUUID();
    await store.post({
      id,
      kind: "sale",
      date: "2026-12-20",
      memo: "",
      input: { amount: 155000, income_account_id: income, money_account_id: remote.roleAccount("cash").id },
    });
    let fail = true,
      sent = 0,
      clock = 1_000_000;
    const transport: Transport = {
      async rpc<T>(fn: string, args: Record<string, unknown>) {
        if (fn !== "post_entry") return bookPage(remote) as T;
        if (fail) {
          fail = false;
          throw failure;
        }
        sent++;
        const p = object(args.p);
        remote.post({ ...p, input: inputFromSql(p.input) } as unknown as Draft, {
          no: 40,
          created_at: "2026-12-20T10:00:00Z",
        });
        return bookPage(remote).entries.find(e => e.id === id) as T;
      },
      async entry() {
        return null;
      },
    };
    const sync = new Sync(local, transport, {
      online: () => true,
      ready: async () => true,
      now: () => clock,
    });
    cleanups.push(() => sync.stop());
    await sync.run();
    const waiting = local.getSnapshot().outbox.find(i => i.op_id === id)!;
    expect(waiting.status).toBe("queued");
    expect(waiting.error).toBeUndefined();
    clock += 60_000;
    await sync.run();
    expect(sent).toBe(1);
    expect(local.getSnapshot().outbox).toHaveLength(0);
    expect(store.getSnapshot()!.entries.get(id)).toMatchObject({ no: 40, pending: false, amount: 155000 });
  },
);
it("a real refusal (books closed) is still shown as not saved", async () => {
  const remote = sampleBook(true),
    local = await openLocalStore(crypto.randomUUID(), remote.organization.id, `auth-${crypto.randomUUID()}`);
  cleanups.push(() => local.close());
  await local.update(s => applyPage(s, bookPage(remote)));
  const store = new BookStore(
    local,
    () => {},
    () => false,
  );
  cleanups.push(() => store.dispose());
  const income = [...remote.accounts.values()].find(a => a.code === 4010)!.id,
    id = crypto.randomUUID();
  await store.post({
    id,
    kind: "sale",
    date: "2026-12-20",
    memo: "",
    input: { amount: 155000, income_account_id: income, money_account_id: remote.roleAccount("cash").id },
  });
  const transport: Transport = {
    async rpc<T>(fn: string) {
      if (fn === "post_entry")
        throw { code: "P0001", hint: "date_locked", message: "Books are closed through 30 Nov 2026" };
      return bookPage(remote) as T;
    },
    async entry() {
      return null;
    },
  };
  const sync = new Sync(local, transport, { online: () => true });
  cleanups.push(() => sync.stop());
  await sync.run();
  expect(local.getSnapshot().outbox.find(i => i.op_id === id)).toMatchObject({
    status: "rejected",
    error: { code: "date_locked" },
  });
});

import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import { fixture, rpc, uid } from "./fixture";
import { openLocalStore } from "../src/data/store";
import { BookStore, applyPage } from "../src/data/book-store";
import { Sync } from "../src/data/sync";
import { appError } from "../src/data/supabase";
import type { PullPage, Transport } from "../src/data/types";
it("queued settings sync through real RPCs; a remote close rejects the earlier offline draft and reopen recovers", async () => {
  const f = await fixture(),
    local = await openLocalStore(f.userA, f.org, `books-${uid()}`);
  const writes = new BookStore(
    local,
    () => {},
    () => true,
  );
  const transport: Transport = {
    async rpc<T>(fn: string, args: Record<string, unknown>) {
      try {
        return await rpc<T>(f.db, fn, ...Object.values(args));
      } catch (e) {
        throw appError(e);
      }
    },
    async entry() {
      return null;
    },
  };
  const sync = new Sync(local, transport, { online: () => true });
  try {
    const page = await rpc<PullPage>(f.db, "pull_changes", f.org, 0, 500);
    await local.update(s => applyPage(s, page));
    await writes.write("save_profile", { name: "Books owner" });
    await writes.write("save_organization", {
      name: "Books business",
      phone: "0300",
      address: "Main bazaar",
      fy_start_month: 7,
    });
    expect(local.getSnapshot().outbox).toHaveLength(2);
    await sync.run();
    expect(local.getSnapshot().outbox).toHaveLength(0);
    expect(
      (await f.db.query<{ name: string }>("select name from public.profiles where user_id=$1", [f.userA]))
        .rows[0]?.name,
    ).toBe("Books owner");
    expect(writes.getSnapshot()!.organization).toMatchObject({
      name: "Books business",
      phone: "0300",
      address: "Main bazaar",
      fy_start_month: 7,
    });
    const id = uid();
    await writes.post({
      id,
      kind: "sale",
      date: "2020-06-15",
      input: { amount: 155000, money_account_id: f.byRole.cash, income_account_id: f.byCode[4010] },
    });
    await rpc(f.db, "close_books", f.org, "2020-09-30", uid());
    await sync.run();
    expect(local.getSnapshot().outbox).toHaveLength(1);
    expect(local.getSnapshot().outbox[0]).toMatchObject({
      status: "rejected",
      error: { code: "date_locked", message: "Books are closed through 30 Sep 2020" },
    });
    expect(writes.getSnapshot()!.entries.has(id)).toBe(false);
    expect(sync.status.getSnapshot().rejected).toBe(1);
    await writes.write("reopen_books");
    await sync.run();
    expect(writes.getSnapshot()!.organization.lock_date).toBeNull();
    await writes.retryRejected(id, {
      id,
      kind: "sale",
      date: "2020-06-15",
      input: { amount: 155000, money_account_id: f.byRole.cash, income_account_id: f.byCode[4010] },
    });
    await sync.run();
    expect(local.getSnapshot().outbox).toHaveLength(0);
    expect([...writes.getSnapshot()!.entries.values()].find(e => e.kind === "sale")).toMatchObject({
      amount: 155000,
      pending: false,
    });
  } finally {
    sync.stop();
    writes.dispose();
    local.close();
    await f.db.close();
  }
}, 60000);
it("two offline devices record the same bill: the first one counts, the second is kept for review and nothing posts twice", async () => {
  const f = await fixture(),
    bill = uid(),
    transport: Transport = {
      async rpc<T>(fn: string, args: Record<string, unknown>) {
        try {
          return await rpc<T>(f.db, fn, ...Object.values(args));
        } catch (e) {
          throw appError(e);
        }
      },
      async entry() {
        return null;
      },
    };
  const device = async () => {
    const local = await openLocalStore(f.userA, f.org, `bills-${uid()}`),
      writes = new BookStore(
        local,
        () => {},
        () => true,
      ),
      sync = new Sync(local, transport, { online: () => true });
    const page = await rpc<PullPage>(f.db, "pull_changes", f.org, 0, 500);
    await local.update(s => applyPage(s, page));
    return {
      local,
      writes,
      sync,
      stop() {
        sync.stop();
        writes.dispose();
        local.close();
      },
    };
  };
  const a = await device(),
    b = await device();
  const rent = () => ({
    id: uid(),
    kind: "expense" as const,
    date: "2020-06-01",
    input: {
      amount: 1000000,
      expense_account_id: f.byCode[5020],
      money_account_id: f.byRole.cash,
      bill_id: bill,
      bill_month: "2020-06",
    },
  });
  try {
    const first = rent(),
      second = rent();
    await a.writes.post(first);
    await b.writes.post(second);
    await a.sync.run();
    await b.sync.run();
    await a.sync.run();
    expect(a.local.getSnapshot().outbox).toHaveLength(0);
    expect(b.local.getSnapshot().outbox).toHaveLength(1);
    expect(b.local.getSnapshot().outbox[0]).toMatchObject({
      op_id: second.id,
      status: "rejected",
      error: {
        code: "bill",
        message: expect.stringMatching(/^This bill is already recorded for that month, in entry #\d+$/),
      },
    });
    // Both devices now show the one accepted entry.
    for (const d of [a, b])
      expect(
        [...d.writes.getSnapshot()!.entries.values()].filter(e => e.kind === "expense").map(e => e.id),
      ).toEqual([first.id]);
  } finally {
    a.stop();
    b.stop();
    await f.db.close();
  }
}, 60000);

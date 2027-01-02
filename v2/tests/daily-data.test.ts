import "fake-indexeddb/auto";
import { afterEach, expect, it } from "vitest";
import { BookStore, applyPage, project } from "../src/data/book-store";
import { openLocalStore } from "../src/data/store";
import { Sync } from "../src/data/sync";
import { bookPage, sampleBook } from "../src/dev/daily-fixture";
import { accountBalances } from "../src/engine/reports";
import { inputFromSql, object } from "../src/engine/validation";
import { ordered } from "../src/data/outbox";
import type { Draft } from "../src/engine/types";
import type { Transport } from "../src/data/types";
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const fn of cleanups.splice(0).reverse()) fn();
});
async function sandbox() {
  const remote = sampleBook(true),
    page = bookPage(remote),
    user = crypto.randomUUID(),
    namespace = `daily-${crypto.randomUUID()}`;
  const local = await openLocalStore(user, remote.organization.id, namespace);
  cleanups.push(() => local.close());
  await local.update(s => applyPage(s, page));
  const store = new BookStore(
    local,
    () => {},
    () => false,
  );
  cleanups.push(() => store.dispose());
  const cash = remote.roleAccount("cash").id,
    income = [...remote.accounts.values()].find(a => a.code === 4010)!.id;
  const draft = (): Draft => ({
    id: crypto.randomUUID(),
    kind: "sale",
    date: "2026-12-20",
    memo: "Offline",
    input: { amount: 155000, income_account_id: income, money_account_id: cash },
  });
  return { local, store, remote, namespace, user, draft, cash };
}
it("offline pending survives LocalStore reload, appears in today/transactions, then sync assigns its number", async () => {
  const s = await sandbox(),
    d = s.draft();
  await s.store.post(d);
  await s.store.post(d);
  expect(s.local.getSnapshot().outbox).toHaveLength(1);
  expect(s.store.getSnapshot()!.entries.get(d.id)).toMatchObject({ amount: 155000, no: null, pending: true });
  s.store.dispose();
  s.local.close();
  const reopened = await openLocalStore(s.user, s.remote.organization.id, s.namespace);
  cleanups.push(() => reopened.close());
  const books = new BookStore(reopened);
  cleanups.push(() => books.dispose());
  expect([...books.getSnapshot()!.entries.values()].filter(e => e.date === "2026-12-20")).toHaveLength(1);
  const { transactionIndex } = await import("../src/app/daily/transactions");
  expect(transactionIndex(books.getSnapshot()!)[0]?.entry).toMatchObject({ pending: true, no: null });
  let calls = 0;
  const transport: Transport = {
    async rpc<T>(fn: string, args: Record<string, unknown>) {
      if (fn === "post_entry") {
        calls++;
        const p = object(args.p);
        s.remote.post({ ...p, input: inputFromSql(p.input) } as unknown as Draft, {
          no: 1,
          created_at: "2026-12-20T10:00:00Z",
        });
        return bookPage(s.remote).entries[0] as T;
      }
      return bookPage(s.remote) as T;
    },
    async entry() {
      return null;
    },
  };
  const sync = new Sync(reopened, transport, { online: () => true });
  cleanups.push(() => sync.stop());
  await sync.run();
  expect(calls).toBe(1);
  expect(reopened.getSnapshot().outbox).toHaveLength(0);
  expect(books.getSnapshot()!.entries.get(d.id)).toMatchObject({ no: 1, pending: false, amount: 155000 });
});
it("offline post Undo restores all balances; delete Undo restores only that entry", async () => {
  const s = await sandbox(),
    before = accountBalances(s.store.getSnapshot()!, "2026-12-20"),
    d = s.draft();
  await s.store.post(d);
  await s.store.remove(d.id);
  expect(accountBalances(s.store.getSnapshot()!, "2026-12-20")).toEqual(before);
  await s.store.restore(d.id);
  expect(s.store.getSnapshot()!.entries.get(d.id)?.deleted_at).toBeNull();
  expect(s.store.getSnapshot()!.entries.get(d.id)?.amount).toBe(155000);
  expect(ordered(s.local.getSnapshot().outbox).map(i => i.fn)).toEqual([
    "post_entry",
    "delete_entry",
    "restore_entry",
  ]);
});
it("invalid draft retains no entry/outbox and repeated lost-result callers reuse the stable request", async () => {
  const s = await sandbox(),
    d = s.draft();
  await expect(s.store.post({ ...d, input: { ...(d.input as object), amount: 0 } })).rejects.toMatchObject({
    field: "amount",
  });
  expect(s.local.getSnapshot().outbox).toHaveLength(0);
  await s.store.post(d);
  const original = s.local.getSnapshot().outbox[0];
  await s.store.post(d);
  expect(s.local.getSnapshot().outbox).toEqual([original]);
  await expect(s.store.post({ ...d, memo: "Changed retry" })).rejects.toMatchObject({ code: "idempotency" });
});
it.each([
  ["customer", "dr", "receivable"],
  ["customer", "cr", "customer_advance"],
  ["supplier", "dr", "supplier_advance"],
  ["supplier", "cr", "payable"],
  ["lender", "cr", "loan"],
] as const)("person %s opening %s queues atomically on %s", async (kind, side, role) => {
  const s = await sandbox(),
    id = crypto.randomUUID(),
    opening = {
      id: crypto.randomUUID(),
      kind: "opening" as const,
      date: "2026-12-20",
      input: { person_id: id, account_id: s.remote.roleAccount(role).id, amount: 450000, side },
    };
  await s.store.addPerson({ id, name: "New person", kind, phone: "0300" }, opening);
  expect(ordered(s.local.getSnapshot().outbox).map(i => i.fn)).toEqual(["save_person", "post_entry"]);
  expect(s.store.getSnapshot()!.lines.get(opening.id)![0]).toMatchObject({
    account_id: s.remote.roleAccount(role).id,
    person_id: id,
    debit: side === "dr" ? 450000 : 0,
    credit: side === "cr" ? 450000 : 0,
  });
  await s.store.addPerson({ id, name: "New person", kind, phone: "0300" }, opening);
  expect(s.local.getSnapshot().outbox).toHaveLength(2);
});
it("invalid person opening rolls back the person and opening together", async () => {
  const s = await sandbox(),
    id = crypto.randomUUID();
  await expect(
    s.store.addPerson(
      { id, name: "Rollback", kind: "customer", phone: "" },
      {
        id: crypto.randomUUID(),
        kind: "opening",
        date: "2026-12-20",
        input: { person_id: id, account_id: s.remote.roleAccount("loan").id, amount: 450000, side: "cr" },
      },
    ),
  ).rejects.toThrow();
  expect(s.local.getSnapshot().outbox).toHaveLength(0);
  expect(s.store.getSnapshot()!.people.has(id)).toBe(false);
});
it("rejected discard removes only the rejected op and never touches committed data", async () => {
  const s = await sandbox(),
    d = s.draft(),
    first = s.remote.post(d, { no: 1, created_at: "2026-12-20T10:00:00Z" });
  const server = bookPage(s.remote).entries.find(e => e.id === first.id)!;
  await s.local.update(state => {
    applyPage(state, bookPage(s.remote));
    state.outbox.push({
      op_id: "rejected",
      fn: "update_entry",
      status: "rejected",
      attempts: 1,
      created_at: "2026-12-20T11:00:00Z",
      args: { p_org: s.remote.organization.id, p: { ...d, memo: "Rejected" } },
      error: { code: "date_locked", message: "Books are closed through 30 Sep 2026", retryable: false },
    });
  });
  const other = s.draft();
  await s.store.post(other);
  await s.store.discardRejected("rejected");
  expect(s.local.getSnapshot().entries.find(r => r.id === first.id)?.server).toEqual(server);
  expect(s.local.getSnapshot().outbox.map(i => i.op_id)).toEqual([other.id]);
  await expect(s.store.discardRejected(other.id)).rejects.toMatchObject({ code: "review" });
});
it("Post again replaces a rejected post with a fresh request, and invalid retry preserves review", async () => {
  const s = await sandbox(),
    d = s.draft();
  await s.store.post(d);
  await s.local.update(state => {
    state.outbox[0]!.status = "rejected";
    state.outbox[0]!.error = {
      code: "date_locked",
      message: "Books are closed through 30 Sep 2026",
      retryable: false,
    };
  });
  await expect(
    s.store.retryRejected(d.id, { ...d, input: { ...(d.input as object), amount: 0 } }),
  ).rejects.toThrow();
  expect(s.local.getSnapshot().outbox[0]?.status).toBe("rejected");
  const request = await s.store.retryRejected(d.id, d);
  expect(request).not.toBe(d.id);
  expect(s.local.getSnapshot().outbox[0]).toMatchObject({ op_id: request, status: "queued", attempts: 0 });
  expect(s.store.getSnapshot()!.entries.get(request)?.amount).toBe(155000);
  expect(s.store.getSnapshot()!.entries.has(d.id)).toBe(false);
});
it("conflict retry uses the server edit version and preserves the rejected user request until retry", async () => {
  const s = await sandbox(),
    d = s.draft();
  s.remote.post(d, { no: 1, created_at: "2026-12-20T10:00:00Z" });
  const row = bookPage(s.remote).entries[0]!;
  row.edit_version = 7;
  await s.local.update(state => {
    applyPage(state, { ...bookPage(s.remote), entries: [row] });
    state.outbox.push({
      op_id: "conflict",
      fn: "update_entry",
      status: "rejected",
      attempts: 1,
      created_at: "2026-12-20T11:00:00Z",
      args: { p: { ...d, memo: "User copy" } },
      error: { code: "conflict", message: "Changed on another device", retryable: false },
    });
  });
  expect(project(s.local.getSnapshot()).book!.entries.get(d.id)?.memo).toBe("Offline");
  expect(object(s.local.getSnapshot().outbox[0]!.args.p).memo).toBe("User copy");
  const key = await s.store.retryRejected("conflict", { ...d, memo: "Resolved" });
  expect(object(s.local.getSnapshot().outbox[0]!.args.p)).toMatchObject({ id: d.id, op_id: key, version: 7 });
});

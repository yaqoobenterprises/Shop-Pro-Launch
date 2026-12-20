import "fake-indexeddb/auto";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { fixture, rpc, report, uid, type Fixture } from "./fixture";
import { engineRows } from "./engine-fixture";
import { BookStore, applyPage } from "../src/data/book-store";
import { openLocalStore, type LocalStore } from "../src/data/store";
import { Sync } from "../src/data/sync";
import { AppError, appError } from "../src/data/supabase";
import { heldItems } from "../src/data/outbox";
import { Atom } from "../src/data/observable";
import { DataRuntime } from "../src/data/runtime";
import type { Auth } from "../src/data/auth";
import type { Session } from "@supabase/supabase-js";
import { Book } from "../src/engine/book";
import { accountBalances, personBalances, ageing } from "../src/engine/reports";
import { inputToSql } from "../src/engine/validation";
import type { Draft } from "../src/engine/types";
import type { PullPage, ServerEntry, Transport } from "../src/data/types";

describe("durable offline data and ordered sync", () => {
  let f: Fixture;
  const cleanup: (() => void)[] = [];
  beforeAll(async () => {
    f = await fixture();
  });
  afterAll(async () => {
    await f?.db.close();
  });
  afterEach(() => {
    for (const fn of cleanup.splice(0).reverse()) fn();
  });
  async function sandbox() {
    const org = await rpc<string>(
      f.db,
      "create_organization",
      `Data ${uid()}`,
      "Owner",
    );
    const rows = await engineRows({ ...f, org });
    let online = false,
      clock = Date.now();
    const namespace = `data-test-${uid()}`,
      store = await openLocalStore(f.userA, org, namespace);
    cleanup.push(() => store.close());
    await store.update((s) => {
      s.organizations = [rows.organization];
      s.accounts = rows.accounts;
      s.people = rows.people;
      s.items = rows.items;
    });
    const calls: { fn: string; args: Record<string, unknown> }[] = [];
    const transport: Transport = {
      async rpc<T>(fn: string, args: Record<string, unknown>) {
        calls.push({ fn, args: structuredClone(args) });
        return rpc<T>(f.db, fn, ...Object.values(args));
      },
      async entry(org, id) {
        return (
          (
            await f.db.query<{ row: ServerEntry }>(
              `select to_jsonb(e)||jsonb_build_object('lines',coalesce((select jsonb_agg(to_jsonb(l) order by id) from public.entry_lines l where l.entry_id=e.id),'[]')) row from public.entries e where org_id=$1 and id=$2`,
              [org, id],
            )
          ).rows[0]?.row ?? null
        );
      },
    };
    const sync = new Sync(store, transport, {
      online: () => online,
      now: () => clock,
    });
    cleanup.push(() => sync.stop());
    const kick = vi.fn(),
      book = new BookStore(store, kick, () => online);
    cleanup.push(() => book.dispose());
    const cash = rows.accounts.find((a) => a.role === "cash")!.id,
      income = rows.accounts.find((a) => a.code === 4010)!.id;
    const draft = (amount = 100): Draft => ({
      id: uid(),
      kind: "owner_in",
      date: "2020-06-15",
      input: { amount, money_account_id: cash },
    });
    return {
      org,
      rows,
      namespace,
      store,
      sync,
      transport,
      calls,
      book,
      kick,
      cash,
      income,
      draft,
      connect: () => {
        online = true;
      },
      advance: (ms: number) => {
        clock += ms;
      },
    };
  }
  it("queues offline atomically, survives reload, and sends once online", async () => {
    const s = await sandbox(),
      draft = s.draft();
    await s.book.post(draft);
    expect(s.kick).toHaveBeenCalledOnce();
    expect(s.calls).toHaveLength(0);
    const queued = s.store.getSnapshot();
    expect(queued.outbox).toHaveLength(1);
    expect(queued.entries[0]?.pending?.no).toBeNull();
    s.book.dispose();
    s.sync.stop();
    s.store.close();
    const reloaded = await openLocalStore(f.userA, s.org, s.namespace);
    cleanup.push(() => reloaded.close());
    const book = new BookStore(reloaded),
      sync = new Sync(reloaded, s.transport, { online: () => true });
    cleanup.push(() => {
      sync.stop();
      book.dispose();
    });
    expect(book.getSnapshot()!.entries.get(draft.id)?.amount).toBe(100);
    await sync.run();
    expect(reloaded.getSnapshot().outbox).toEqual([]);
    expect(book.getSnapshot()!.entries.get(draft.id)?.no).toBe(1);
    expect(s.calls.filter((c) => c.fn === "post_entry")).toHaveLength(1);
    expect(reloaded.getSnapshot().entries[0]?.pending).toBeUndefined();
  });
  it("retries a lost reply with exactly the same request and one server entry", async () => {
    const s = await sandbox(),
      original = s.transport.rpc.bind(s.transport);
    let lost = true;
    s.transport.rpc = async <T>(
      fn: string,
      args: Record<string, unknown>,
      signal?: AbortSignal,
    ) => {
      const result = await original<T>(fn, args, signal);
      if (fn === "post_entry" && lost) {
        lost = false;
        throw new TypeError("network lost response");
      }
      return result;
    };
    const draft = s.draft();
    await s.book.post(draft);
    s.connect();
    await s.sync.run();
    expect(s.store.getSnapshot().outbox[0]?.status).toBe("queued");
    expect(s.sync.status.getSnapshot().state).toBe("offline");
    s.advance(1000);
    await s.sync.run();
    const posts = s.calls.filter((c) => c.fn === "post_entry");
    expect(posts).toHaveLength(2);
    expect(posts[1]?.args).toEqual(posts[0]?.args);
    expect(
      (
        await f.db.query<{ n: number }>(
          "select count(*)::int n from public.entries where org_id=$1",
          [s.org],
        )
      ).rows[0]?.n,
    ).toBe(1);
    expect(s.store.getSnapshot().outbox).toEqual([]);
    expect(s.book.getSnapshot()!.entries.size).toBe(1);
  });
  it("uses today's business date despite old organization metadata and makes duplicate posts idempotent", async () => {
    const s = await sandbox();
    await s.store.update((state) => {
      state.organizations[0]!.updated_at = "2020-01-01T00:00:00Z";
    });
    const date = new Intl.DateTimeFormat("en-CA", {
        timeZone: s.rows.organization.timezone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date()),
      draft = { ...s.draft(), date };
    await s.book.post(draft);
    await s.book.post(draft);
    expect(s.store.getSnapshot().outbox).toHaveLength(1);
    await expect(
      s.book.post({ ...draft, memo: "Changed" }),
    ).rejects.toMatchObject({ code: "idempotency" });
    s.connect();
    await s.sync.run();
    await s.book.post(draft);
    expect(s.store.getSnapshot().outbox).toEqual([]);
    expect(s.book.getSnapshot()!.entries.size).toBe(1);
  });
  it("projects offline bank/item writes in order and preserves drawings' debit normal", async () => {
    const s = await sandbox(),
      drawings = s.rows.accounts.find((a) => a.role === "drawings")!,
      bank = uid(),
      item = uid();
    await s.book.write("save_account", {
      id: drawings.id,
      name: "Drawings renamed",
    });
    expect(s.book.getSnapshot()!.accounts.get(drawings.id)?.normal).toBe("dr");
    await s.book.post({
      id: uid(),
      kind: "owner_out",
      date: "2020-06-15",
      input: { amount: 101, money_account_id: s.cash },
    });
    await s.book.write("save_account", {
      id: bank,
      name: "Offline bank",
      type: "asset",
      bank: true,
    });
    await s.book.write("save_item", {
      id: item,
      name: "Offline item",
      income_account_id: s.income,
    });
    await s.book.post({
      id: uid(),
      kind: "purchase",
      date: "2020-06-16",
      input: {
        items: [{ item_id: item, qtyMilli: 1000, unit_cost: 500 }],
        money_account_id: bank,
      },
    });
    expect(s.book.getSnapshot()!.stock(item)).toMatchObject({
      qtyMilli: 1000,
      value: 500,
    });
    s.connect();
    await s.sync.run();
    expect(s.store.getSnapshot().outbox).toEqual([]);
    expect(s.book.getSnapshot()!.accounts.get(drawings.id)?.normal).toBe("dr");
    expect(s.book.getSnapshot()!.items.has(item)).toBe(true);
  });
  it.each([false, true])(
    "orders offline person before sale and holds dependencies when rejected=%s",
    async (rejected) => {
      const s = await sandbox(),
        person = uid();
      await s.book.write("save_person", {
        id: person,
        name: "Offline customer",
        kind: "customer",
      });
      const draft: Draft = {
        id: uid(),
        kind: "sale",
        date: "2020-06-15",
        input: { amount: 100, income_account_id: s.income, person_id: person },
      };
      await s.book.post(draft);
      const original = s.transport.rpc.bind(s.transport);
      s.transport.rpc = async <T>(
        fn: string,
        args: Record<string, unknown>,
        signal?: AbortSignal,
      ) => {
        if (rejected && fn === "save_person") {
          s.calls.push({ fn, args });
          throw new AppError(
            "name_taken",
            "A customer called Offline customer already exists",
          );
        }
        return original<T>(fn, args, signal);
      };
      s.connect();
      await s.sync.run();
      const writes = s.calls
        .filter((c) => c.fn !== "pull_changes")
        .map((c) => c.fn);
      if (rejected) {
        expect(writes).toEqual(["save_person"]);
        expect(
          s.store.getSnapshot().outbox.find((i) => i.fn === "save_person")
            ?.error?.code,
        ).toBe("name_taken");
        expect(heldItems(s.store.getSnapshot().outbox).has(draft.id)).toBe(
          true,
        );
        expect(s.book.getSnapshot()!.entries.has(draft.id)).toBe(false);
      } else {
        expect(writes).toEqual(["save_person", "post_entry"]);
        expect(s.book.getSnapshot()!.entries.get(draft.id)?.no).toBe(1);
      }
    },
  );
  it("rejects a locked draft with its message, removes its projection and continues unrelated work", async () => {
    const s = await sandbox(),
      locked = s.draft(),
      other = s.draft(200);
    await s.book.post(locked);
    await s.book.post(other);
    const original = s.transport.rpc.bind(s.transport);
    s.transport.rpc = async <T>(
      fn: string,
      args: Record<string, unknown>,
      signal?: AbortSignal,
    ) => {
      if (fn === "post_entry" && (args.p as { id: string }).id === locked.id)
        throw new AppError(
          "date_locked",
          "Books are closed through 30 Sep 2026",
        );
      return original<T>(fn, args, signal);
    };
    s.connect();
    await s.sync.run();
    expect(s.store.getSnapshot().outbox).toHaveLength(1);
    expect(s.store.getSnapshot().outbox[0]?.error).toEqual({
      code: "date_locked",
      message: "Books are closed through 30 Sep 2026",
      retryable: false,
    });
    expect(s.book.getSnapshot()!.entries.has(locked.id)).toBe(false);
    expect(s.book.getSnapshot()!.entries.get(other.id)?.amount).toBe(200);
    expect(s.sync.status.getSnapshot()).toEqual({
      state: "synced",
      pending: 0,
      rejected: 1,
    });
  });
  it("keeps a conflicting user's draft and fetches the server row even past the cursor", async () => {
    const s = await sandbox(),
      draft = s.draft();
    await s.book.post(draft);
    s.connect();
    await s.sync.run();
    const old = s.store
      .getSnapshot()
      .entries.find((r) => r.id === draft.id)!.server!;
    await s.book.update(draft.id, {
      date: draft.date,
      input: { amount: 200, money_account_id: s.cash },
    });
    await rpc(f.db, "update_entry", s.org, {
      id: draft.id,
      op_id: uid(),
      version: old.edit_version,
      date: draft.date,
      memo: "Server wins",
      input: { amount: 300, money_account_id: s.cash },
    });
    await s.sync.run();
    const item = s.store.getSnapshot().outbox[0]!;
    expect(item.status).toBe("rejected");
    expect(item.error?.code).toBe("conflict");
    expect((item.args.p as { input: { amount: number } }).input.amount).toBe(
      200,
    );
    expect(s.book.getSnapshot()!.entries.get(draft.id)?.amount).toBe(300);
    expect(s.book.getSnapshot()!.entries.get(draft.id)?.memo).toBe(
      "Server wins",
    );
  });
  it("uses acknowledged edit versions for queued edits, delete and restore", async () => {
    const s = await sandbox(),
      draft = s.draft();
    await s.book.post(draft);
    await s.book.update(draft.id, {
      date: draft.date,
      input: { amount: 250, money_account_id: s.cash },
    });
    await s.book.remove(draft.id);
    await s.book.restore(draft.id);
    s.connect();
    await s.sync.run();
    expect(s.store.getSnapshot().outbox).toEqual([]);
    expect(s.book.getSnapshot()!.entries.get(draft.id)?.amount).toBe(250);
    expect(s.book.getSnapshot()!.entries.get(draft.id)?.deleted_at).toBeNull();
    const calls = s.calls.filter((c) => c.fn !== "pull_changes");
    expect(calls.map((c) => c.fn)).toEqual([
      "post_entry",
      "update_entry",
      "delete_entry",
      "restore_entry",
    ]);
    expect((calls[1]?.args.p as { version: number }).version).toBe(1);
    expect(calls[2]?.args.p_version).toBe(2);
    expect(s.book.getSnapshot()!.entries.get(draft.id)?.edit_version).toBe(4);
  });
  it.each(["update", "delete"] as const)("pushes an offline receipt then %s using edit versions and converges with the server", async (action) => {
    const s = await sandbox(), person = uid();
    await rpc(f.db, "save_person", s.org, { id: person, name: "Backdated customer", kind: "customer" });
    const sale = await rpc<ServerEntry>(f.db, "post_entry", s.org, {
      id: uid(), kind: "sale", date: "2020-02-10",
      input: { amount: 10000, income_account_id: s.income, person_id: person },
    });
    const page = await rpc<PullPage>(f.db, "pull_changes", s.org, 0, 500);
    await s.store.update(state => applyPage(state, page));
    await s.book.post({ id: uid(), kind: "receive", date: "2020-02-01",
      input: { amount: 3000, money_account_id: s.cash, person_id: person } });
    if (action === "update")
      await s.book.update(sale.id, { date: sale.date, memo: "Offline edit",
        input: { ...sale.input as object, amount: 12000 } });
    else await s.book.remove(sale.id);
    const queued = s.store.getSnapshot().outbox[1]!;
    expect(action === "update" ? (queued.args.p as {version: number}).version : queued.args.p_version).toBe(sale.edit_version);
    // The server also re-derives the sale before A reconnects.
    await rpc(f.db, "post_entry", s.org, { id: uid(), kind: "receive", date: "2020-02-02",
      input: { amount: 1000, money_account_id: s.cash, person_id: person } });
    s.connect();
    await s.sync.run();
    expect(s.store.getSnapshot().outbox).toEqual([]);
    const writes = s.calls.filter(c => c.fn !== "pull_changes");
    expect(writes.map(c => c.fn)).toEqual(["post_entry", action === "update" ? "update_entry" : "delete_entry"]);
    const remote = new Book(await engineRows({ ...f, org: s.org }, true, true));
    const local = s.book.getSnapshot()!;
    const key = (l: import("../src/engine/types").Line) => JSON.stringify([
      l.entry_id, l.account_id, l.person_id, l.item_id, l.qtyMilli, l.debit, l.credit,
    ]);
    expect([...local.lines.values()].flat().map(key).sort()).toEqual([...remote.lines.values()].flat().map(key).sort());
    expect(local.entries.get(sale.id)?.edit_version).toBe(sale.edit_version + 1);
    expect(local.entries.get(sale.id)?.amount).toBe(action === "update" ? 12000 : 10000);
    expect(Boolean(local.entries.get(sale.id)?.deleted_at)).toBe(action === "delete");
    expect(accountBalances(local, "2020-12-31")).toEqual(accountBalances(remote, "2020-12-31"));
    expect(personBalances(local, "2020-12-31")).toEqual(personBalances(remote, "2020-12-31"));
    expect(ageing(local, "receivable", "2020-12-31")).toEqual(ageing(remote, "receivable", "2020-12-31"));
  });

  it("auth readiness retains the queue and retries with the existing 1/2/5/10/30-second backoff", async () => {
    const s = await sandbox(); await s.book.post(s.draft());
    let now = 0, allowed = false;
    const ready = vi.fn(async () => allowed);
    const sync = new Sync(s.store, s.transport, { online: () => true, now: () => now, ready });
    cleanup.push(() => sync.stop());
    for (const [index, delay] of [1000, 2000, 5000, 10000, 30000].entries()) {
      await sync.run(); expect(ready).toHaveBeenCalledTimes(index + 1);
      expect(s.calls).toHaveLength(0); expect(s.store.getSnapshot().outbox).toHaveLength(1);
      now += delay - 1; await sync.run(); expect(ready).toHaveBeenCalledTimes(index + 1); now++;
    }
    allowed = true; await sync.run();
    expect(s.store.getSnapshot().outbox).toEqual([]);
    expect(s.calls.filter(c => c.fn === "post_entry")).toHaveLength(1);
    expect(sync.status.getSnapshot().state).toBe("synced");
  });
  it("persists paged rows and cursor together and rolls back invalid pages", async () => {
    const s = await sandbox(),
      base = await rpc<PullPage>(f.db, "pull_changes", s.org, 0, 500),
      original = s.transport.rpc.bind(s.transport);
    let pages = 0;
    s.transport.rpc = async <T>(
      fn: string,
      args: Record<string, unknown>,
      signal?: AbortSignal,
    ) => {
      if (fn !== "pull_changes") return original<T>(fn, args, signal);
      const after = s.store.getSnapshot().meta.cursor;
      if (pages++ === 0)
        return {
          ...base,
          cursor: 10,
          more: true,
          accounts: base.accounts.slice(0, 2),
        } as T;
      expect(after).toBe(10);
      expect(s.store.getSnapshot().meta.synced_at).toBeUndefined();
      expect(
        s.store
          .getSnapshot()
          .accounts.some((a) => a.id === base.accounts[0]?.id),
      ).toBe(true);
      return { ...base, cursor: 20, more: false } as T;
    };
    s.connect();
    await s.sync.run();
    expect(pages).toBe(2);
    expect(s.store.getSnapshot().meta.cursor).toBe(20);
    expect(s.store.getSnapshot().meta.synced_at).toEqual(expect.any(String));
    const before = structuredClone(s.store.getSnapshot());
    await expect(
      s.store.update((state) =>
        applyPage(state, {
          ...base,
          cursor: 30,
          accounts: [{ ...base.accounts[0]!, org_id: uid() }],
        }),
      ),
    ).rejects.toMatchObject({ code: "sync_scope" });
    expect(s.store.getSnapshot()).toEqual(before);
    await s.store.reload();
    expect(s.store.getSnapshot()).toEqual(before);
  });
  it("never queues invalid engine input, rolls back aborted writes, and partitions user/business storage", async () => {
    const s = await sandbox(),
      before = structuredClone(s.store.getSnapshot());
    await expect(
      s.book.post({
        ...s.draft(),
        input: { amount: 0, money_account_id: s.cash },
      }),
    ).rejects.toMatchObject({ name: "EngineError", code: "amount" });
    expect(s.store.getSnapshot()).toEqual(before);
    await expect(
      s.store.update((state) => {
        state.meta.cursor = 999;
        state.outbox = [];
        throw new Error("abort");
      }),
    ).rejects.toThrow("abort");
    expect(s.store.getSnapshot()).toEqual(before);
    await expect(
      s.store.update((state) => {
        state.meta.cursor = 999;
        state.accounts.push({
          ...state.accounts[0]!,
          id: undefined as unknown as string,
        });
      }),
    ).rejects.toBeDefined();
    await s.store.reload();
    expect(s.store.getSnapshot()).toEqual(before);
    const other = await openLocalStore(uid(), s.org, s.namespace);
    cleanup.push(() => other.close());
    expect(other.getSnapshot().entries).toEqual([]);
    expect(other.getSnapshot().meta.deviceId).not.toBe(
      s.store.getSnapshot().meta.deviceId,
    );
    await expect(
      s.book.write("close_books", { through: "2020-06-15" }),
    ).rejects.toMatchObject({ code: "offline" });
    await expect(s.book.write("reopen_books")).rejects.toMatchObject({
      code: "offline",
    });
  });
  it("reports offline, syncing and synced with accurate counts and serializes simultaneous pushes", async () => {
    const s = await sandbox(),
      states: string[] = [];
    s.sync.status.subscribe(() =>
      states.push(s.sync.status.getSnapshot().state),
    );
    await s.book.post(s.draft());
    expect(s.sync.status.getSnapshot()).toEqual({
      state: "offline",
      pending: 1,
      rejected: 0,
    });
    let active = 0,
      max = 0;
    const original = s.transport.rpc.bind(s.transport);
    s.transport.rpc = async <T>(
      fn: string,
      args: Record<string, unknown>,
      signal?: AbortSignal,
    ) => {
      active++;
      max = Math.max(max, active);
      try {
        return await original<T>(fn, args, signal);
      } finally {
        active--;
      }
    };
    s.connect();
    await Promise.all([s.sync.run(), s.sync.run(), s.sync.run()]);
    expect(max).toBe(1);
    expect(states).toContain("syncing");
    expect(s.sync.status.getSnapshot()).toEqual({
      state: "synced",
      pending: 0,
      rejected: 0,
    });
  });
  it("backs off 1, 2, 5, 10 and 30 seconds without changing a prepared request", async () => {
    const s = await sandbox(),
      original = s.transport.rpc.bind(s.transport),
      sent: Record<string, unknown>[] = [];
    s.transport.rpc = async <T>(
      fn: string,
      args: Record<string, unknown>,
      signal?: AbortSignal,
    ) => {
      if (fn === "post_entry") {
        sent.push(structuredClone(args));
        throw new AppError("network", "Unavailable", true);
      }
      return original<T>(fn, args, signal);
    };
    await s.book.post(s.draft());
    s.connect();
    for (const delay of [1000, 2000, 5000, 10000, 30000]) {
      await s.sync.run();
      const item = s.store.getSnapshot().outbox[0]!,
        count = sent.length;
      expect(item.retry_at).toBeDefined();
      s.advance(delay - 1);
      await s.sync.run();
      expect(sent).toHaveLength(count);
      s.advance(1);
    }
    expect(sent).toHaveLength(5);
    expect(
      sent.every((args) => JSON.stringify(args) === JSON.stringify(sent[0])),
    ).toBe(true);
  });
  it("backs off failed pulls at 1, 2, 5, 10 and 30 seconds, including early focus/run requests", async () => {
    const s = await sandbox();
    let reads = 0;
    s.transport.rpc = async <T>() => {
      reads++;
      throw new AppError("network", "Unavailable", true);
    };
    await s.book.post(s.draft());
    s.connect();
    await s.sync.run();
    expect(reads).toBe(1);
    for (const [index, delay] of [1000, 2000, 5000, 10000, 30000].entries()) {
      s.advance(delay - 1);
      await s.sync.run();
      expect(reads).toBe(index + 1);
      s.advance(1);
      await s.sync.run();
      expect(reads).toBe(index + 2);
    }
    expect(s.store.getSnapshot().meta.cursor).toBe(0);
    expect(s.store.getSnapshot().outbox[0]?.attempts).toBe(0);
  });
  it("does not apply a late pull after stop or auth/org disposal", async () => {
    const s = await sandbox(),
      page = await rpc<PullPage>(f.db, "pull_changes", s.org, 0, 500);
    let resolve!: (page: PullPage) => void,
      signal: AbortSignal | undefined,
      entered = false;
    s.transport.rpc = <T>(
      _fn: string,
      _args: Record<string, unknown>,
      abort?: AbortSignal,
    ) => {
      signal = abort;
      entered = true;
      return new Promise<PullPage>((r) => {
        resolve = r;
      }) as Promise<T>;
    };
    s.connect();
    const running = s.sync.run();
    await vi.waitFor(() => expect(entered).toBe(true));
    const before = structuredClone(s.store.getSnapshot());
    s.sync.stop();
    expect(signal?.aborted).toBe(true);
    resolve({ ...page, cursor: 999 });
    await running;
    expect(s.store.getSnapshot()).toEqual(before);
  });
  it("clears the workspace synchronously on sign-out and opens a different user's database", async () => {
    const s = await sandbox(),
      cached = await openLocalStore(f.userA, s.org);
    cleanup.push(() => cached.close());
    await cached.update((state) => {
      state.organizations = [s.rows.organization];
      state.accounts = s.rows.accounts;
    });
    const a = new BookStore(cached);
    cleanup.push(() => a.dispose());
    await a.post(s.draft());
    const session$ = new Atom<Session | null>({
      user: { id: f.userA },
    } as Session);
    const auth = {
      session$,
      ready: Promise.resolve(),
      needsMfa: async () => true,
      client: {},
    } as unknown as Auth;
    const runtime = new DataRuntime(auth, {
      getItem: () => s.org,
      setItem: () => {},
    });
    cleanup.push(() => runtime.dispose());
    await vi.waitFor(() =>
      expect(
        runtime.workspace$.getSnapshot().store?.getSnapshot().outbox,
      ).toHaveLength(1),
    );
    session$.set(null);
    expect(runtime.workspace$.getSnapshot().book).toBeNull();
    expect(runtime.workspace$.getSnapshot().store).toBeNull();
    session$.set({ user: { id: f.userB } } as Session);
    await vi.waitFor(() =>
      expect(
        runtime.workspace$.getSnapshot().store?.getSnapshot().meta.userId,
      ).toBe(f.userB),
    );
    expect(
      runtime.workspace$.getSnapshot().store!.getSnapshot().outbox,
    ).toEqual([]);
  });
  it("runs on sign-in/start, online, focus and visible intervals, and removes listeners on stop", async () => {
    const s = await sandbox();
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    cleanup.push(() => vi.useRealTimers());
    const events = new EventTarget();
    let connected = false,
      visible = false;
    const sync = new Sync(s.store, s.transport, {
      events,
      online: () => connected,
      visible: () => visible,
    });
    cleanup.push(() => sync.stop());
    await s.book.post(s.draft());
    sync.start();
    await sync.run();
    expect(s.calls).toHaveLength(0);
    connected = true;
    events.dispatchEvent(new Event("online"));
    await sync.run();
    expect(s.calls.filter((c) => c.fn === "post_entry")).toHaveLength(1);
    const count = s.calls.length;
    await vi.advanceTimersByTimeAsync(30000);
    expect(s.calls).toHaveLength(count);
    await s.book.post(s.draft());
    visible = true;
    await vi.advanceTimersByTimeAsync(30000);
    await sync.run();
    expect(s.calls.filter((c) => c.fn === "post_entry")).toHaveLength(2);
    await s.book.post(s.draft());
    events.dispatchEvent(new Event("focus"));
    await sync.run();
    expect(s.calls.filter((c) => c.fn === "post_entry")).toHaveLength(3);
    sync.stop();
    const stopped = s.calls.length;
    events.dispatchEvent(new Event("online"));
    events.dispatchEvent(new Event("focus"));
    await vi.advanceTimersByTimeAsync(30000);
    expect(s.calls).toHaveLength(stopped);
  });
});

it("maps private.fail hints, HTTP retryability, network and cancellation errors", () => {
  expect(
    appError({ code: "P0001", hint: "date_locked", message: "Closed" }, 400),
  ).toMatchObject({ code: "date_locked", message: "Closed", retryable: false });
  expect(appError({ message: "Server unavailable" }, 503).retryable).toBe(true);
  expect(appError(new TypeError("fetch failed")).retryable).toBe(true);
  expect(
    appError({ code: "invalid", message: "Bad input" }, 400).retryable,
  ).toBe(false);
  expect(appError({ name: "AbortError" })).toMatchObject({
    code: "cancelled",
    retryable: true,
  });
});

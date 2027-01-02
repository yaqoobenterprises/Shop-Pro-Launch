import "fake-indexeddb/auto";
import { openDB } from "idb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BookStore, applyPage, persistProjection, project } from "../src/data/book-store";
import { openLocalStore, type LocalStore } from "../src/data/store";
import { Sync } from "../src/data/sync";
import type { LocalState, PullPage, ServerEntry, Transport } from "../src/data/types";
import { bookPage, sampleBook } from "../src/dev/daily-fixture";
import type { Book } from "../src/engine/book";
import type { Draft } from "../src/engine/types";
import { inputFromSql } from "../src/engine/validation";

const uid = () => crypto.randomUUID(),
  cleanups: (() => void)[] = [];
afterEach(() => {
  for (const fn of cleanups.splice(0).reverse()) fn();
  vi.restoreAllMocks();
});
const tables = ["organizations", "accounts", "people", "items", "entries", "outbox", "bills"];
/** Everything the device wrote or read while `work` ran, by kind. */
async function counted(work: () => Promise<unknown>) {
  const spies = {
    put: vi.spyOn(IDBObjectStore.prototype, "put"),
    delete: vi.spyOn(IDBObjectStore.prototype, "delete"),
    clear: vi.spyOn(IDBObjectStore.prototype, "clear"),
    getAll: vi.spyOn(IDBObjectStore.prototype, "getAll"),
  };
  await work();
  const result = Object.fromEntries(
    Object.entries(spies).map(([name, spy]) => [name, spy.mock.calls.length]),
  ) as Record<keyof typeof spies, number>;
  for (const spy of Object.values(spies)) spy.mockRestore();
  return result;
}
/** A shop on this device with `extra` more cash sales than the sample books. */
async function shop(extra = 0) {
  const remote = sampleBook(),
    cash = remote.roleAccount("cash").id;
  for (let i = 0; i < extra; i++)
    remote.post(
      {
        id: uid(),
        kind: "owner_in",
        date: "2026-12-01",
        input: { money_account_id: cash, amount: 100 + i },
      } as Draft,
      { no: 5000 + i, created_at: "2026-12-01T10:00:00.000Z" },
    );
  const user = uid(),
    space = `light-${uid()}`,
    open = async () => {
      const s = await openLocalStore(user, remote.organization.id, space);
      cleanups.push(() => s.close());
      return s;
    };
  const local = await open();
  await local.update(s => applyPage(s, bookPage(remote)));
  const books = (store: LocalStore) => {
    const b = new BookStore(
      store,
      () => {},
      () => false,
    );
    cleanups.push(() => b.dispose());
    return b;
  };
  const sale = (amount = 50000): Draft =>
    ({
      id: uid(),
      kind: "owner_in",
      date: remote.today,
      memo: "",
      input: { money_account_id: cash, amount },
    }) as Draft;
  return { remote, local, open, books, sale };
}
const sorted = (s: LocalState) =>
  Object.fromEntries(
    tables.map(t => [
      t,
      [...(s[t as keyof LocalState] as { id?: string; op_id?: string }[])].sort((a, b) =>
        String(a.op_id ?? a.id).localeCompare(String(b.op_id ?? b.id)),
      ),
    ]),
  );
const picture = (book: Book | null) =>
  book && {
    today: book.today,
    organization: book.organization,
    accounts: [...book.accounts],
    people: [...book.people],
    items: [...book.items],
    bills: [...book.bills],
    entries: [...book.entries],
    lines: [...book.entries.keys()].map(id => [id, book.lines.get(id)]),
    balances: [...book.accounts.keys()].map(a => [
      a,
      book.balance(a),
      ...[...book.people.keys()].map(p => book.balance(a, p)),
    ]),
    stock: [...book.items.keys()].map(i => [i, book.stock(i)]),
  };

describe("one save writes only what changed", () => {
  it("one sale in a book of 1,000 entries writes three records and reads none again", async () => {
    const s = await shop(1000),
      store = s.books(s.local),
      before = store.getSnapshot()!.entries.size;
    expect(await counted(() => store.post(s.sale()))).toEqual({ put: 3, delete: 0, clear: 0, getAll: 0 });
    expect(store.getSnapshot()!.entries.size).toBe(before + 1);
  });
  it("a check that finds nothing new writes only the time of the check", async () => {
    const s = await shop(50),
      page = bookPage(s.remote),
      calls: string[] = [];
    const transport: Transport = {
      rpc: async <T>(fn: string) => {
        calls.push(fn);
        return {
          ...page,
          cursor: s.local.getSnapshot().meta.cursor,
          accounts: [],
          people: [],
          items: [],
          bills: [],
          entries: [],
        } as T;
      },
      entry: async () => null,
    };
    let now = Date.now();
    const sync = new Sync(s.local, transport, {
      online: () => true,
      visible: () => true,
      now: () => (now += 30_000),
    });
    cleanups.push(() => sync.stop());
    await sync.run();
    expect(await counted(() => sync.run())).toEqual({ put: 1, delete: 0, clear: 0, getAll: 0 });
    expect(calls).toEqual(["pull_changes", "pull_changes"]);
  });
  it("a change that alters nothing writes nothing and draws nothing again", async () => {
    const s = await shop(),
      heard = vi.fn(),
      revision = s.local.getSnapshot().meta.revision;
    cleanups.push(s.local.subscribe(heard));
    expect(
      await counted(() =>
        s.local.update(state => {
          for (const i of state.outbox) i.status = "queued";
          persistProjection(state);
        }),
      ),
    ).toEqual({ put: 0, delete: 0, clear: 0, getAll: 0 });
    expect(heard).not.toHaveBeenCalled();
    expect(s.local.getSnapshot().meta.revision).toBe(revision);
  });
  it("refuses a change made inside a saved row, which would be shown and never written", async () => {
    const s = await shop();
    await expect(
      s.local.update(state => {
        state.items[0]!.sale_price = 1;
      }),
    ).rejects.toThrow(/read only/);
  });
});

describe("nothing is lost", () => {
  it("a save that breaks in the middle leaves the device exactly as it was, and the same sale can be saved again", async () => {
    const s = await shop(20),
      store = s.books(s.local),
      sale = s.sale(),
      before = structuredClone(s.local.getSnapshot()),
      real = IDBObjectStore.prototype.put;
    let left = 2;
    const broken = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (
      this: IDBObjectStore,
      ...args: Parameters<typeof real>
    ) {
      if (!left--) throw new DOMException("The disk is full", "QuotaExceededError");
      return real.apply(this, args);
    });
    await expect(store.post(sale)).rejects.toThrow("The disk is full");
    broken.mockRestore();
    expect(s.local.getSnapshot()).toEqual(before);
    const again = await s.open();
    expect(sorted(again.getSnapshot())).toEqual(sorted(before));
    expect(again.getSnapshot().meta).toEqual(before.meta);
    await store.post(sale);
    await store.post(sale);
    expect(s.local.getSnapshot().outbox).toHaveLength(1);
    await expect(store.post({ ...sale, memo: "Different" })).rejects.toThrow("already used");
  });
  it("after a restart the device holds exactly what was on the screen", async () => {
    const s = await shop(20),
      store = s.books(s.local),
      first = s.sale();
    await store.post(first);
    await store.post(s.sale(700));
    await store.update(first.id, {
      date: first.date,
      memo: "Corrected",
      input: { ...(first.input as object), amount: 90000 },
    });
    await store.remove(first.id);
    const shown = s.local.getSnapshot(),
      again = await s.open();
    expect(sorted(again.getSnapshot())).toEqual(sorted(shown));
    expect(again.getSnapshot().meta).toEqual(shown.meta);
    expect(picture(project(again.getSnapshot()).book)).toEqual(picture(store.getSnapshot()));
  });
  it("two tabs save one after the other and both keep both sales, without reading the books again", async () => {
    const s = await shop(20),
      other = await s.open(),
      one = s.books(s.local),
      two = s.books(other),
      a = s.sale(100),
      b = s.sale(200),
      c = s.sale(300);
    const told = await counted(async () => {
      await one.post(a);
      await vi.waitFor(() => expect(two.getSnapshot()!.entries.has(a.id)).toBe(true));
    });
    expect(told.getAll).toBe(0);
    await two.post(b);
    await one.post(c);
    await vi.waitFor(() => {
      for (const tab of [one, two])
        for (const e of [a, b, c]) expect(tab.getSnapshot()!.entries.has(e.id)).toBe(true);
    });
    expect(sorted(other.getSnapshot())).toEqual(sorted(s.local.getSnapshot()));
    expect(picture(two.getSnapshot())).toEqual(picture(one.getSnapshot()));
  });
  it("a tab still running the previous version rewrites everything, and this one keeps its work and its own", async () => {
    const s = await shop(20),
      store = s.books(s.local),
      mine = s.sale(100),
      theirs = s.sale(200),
      after = s.sale(300);
    await store.post(mine);
    // The way the previous version saves: read all, clear all, write all, then tell other tabs only a number.
    const old = await openDB(s.local.name, 2);
    cleanups.push(() => old.close());
    const tx = old.transaction(["meta", ...tables], "readwrite"),
      meta = await tx.objectStore("meta").get("state"),
      state = { meta } as LocalState;
    for (const t of tables)
      (state as unknown as Record<string, unknown>)[t] = await tx.objectStore(t).getAll();
    state.outbox.push({
      ...structuredClone(state.outbox[0]!),
      op_id: theirs.id,
      created_at: new Date(Date.parse(state.outbox[0]!.created_at) + 1).toISOString(),
      args: { p_org: meta.orgId, p: { ...theirs, input: { ...(theirs.input as object) } } },
    });
    persistProjection(state);
    state.meta.revision++;
    await tx.objectStore("meta").put(state.meta, "state");
    for (const t of tables) {
      await tx.objectStore(t).clear();
      for (const row of state[t as keyof LocalState] as unknown[]) await tx.objectStore(t).put(row);
    }
    await tx.done;
    await store.post(after);
    for (const e of [mine, theirs, after]) expect(store.getSnapshot()!.entries.has(e.id)).toBe(true);
    const again = await s.open();
    expect(
      again
        .getSnapshot()
        .outbox.map(i => i.op_id)
        .sort(),
    ).toEqual([mine.id, theirs.id, after.id].sort());
  });
});

describe("catching up after a long time offline", () => {
  it("300 waiting sales go out in about 300 calls, in order, and end the same as the server", async () => {
    const s = await shop(),
      store = s.books(s.local),
      drafts = Array.from({ length: 300 }, (_, i) => s.sale(100 + i)),
      calls: string[] = [],
      changed = new Set<string>();
    await s.local.update(state => {
      drafts.forEach((d, i) =>
        state.outbox.push({
          op_id: d.id,
          fn: "post_entry",
          args: { p_org: state.meta.orgId, p: { ...d, device_id: state.meta.deviceId } },
          created_at: new Date(Date.now() + i).toISOString(),
          status: "queued",
          attempts: 0,
        }),
      );
      persistProjection(state);
    });
    let no = 9000,
      cursor = s.local.getSnapshot().meta.cursor;
    const server = () => bookPage(s.remote);
    const transport: Transport = {
      rpc: async <T>(fn: string, args: Record<string, unknown>) => {
        calls.push(fn);
        if (fn === "pull_changes") {
          const page = server(),
            rows = page.entries.filter(e => changed.has(e.id));
          changed.clear();
          return {
            ...page,
            cursor,
            more: false,
            accounts: [],
            people: [],
            items: [],
            bills: [],
            entries: rows,
          } as T;
        }
        const p = args.p as Draft;
        s.remote.post({ ...p, input: inputFromSql(p.input) } as Draft, {
          no: no++,
          created_at: String(p.created_at ?? new Date().toISOString()),
        });
        changed.add(p.id);
        cursor++;
        return server().entries.find(e => e.id === p.id) as T;
      },
      entry: async () => null,
    };
    const sync = new Sync(s.local, transport, { online: () => true, visible: () => true });
    cleanups.push(() => sync.stop());
    await sync.run();
    const writes = calls.filter(c => c !== "pull_changes");
    expect(writes).toHaveLength(300);
    expect(calls.length).toBeLessThanOrEqual(315);
    expect(calls.at(-1)).toBe("pull_changes");
    expect(s.local.getSnapshot().outbox).toEqual([]);
    expect([...store.getSnapshot()!.entries.values()].slice(-300).map(e => e.id)).toEqual(
      drafts.map(d => d.id),
    );
    expect(sync.status.getSnapshot()).toEqual({ state: "synced", pending: 0, rejected: 0 });
  }, 60_000);
});

describe("books kept in memory equal books worked out from the start", () => {
  it.each([7, 42, 2026])(
    "after every step of a random day, seed %i",
    async seed => {
      let x = seed;
      const random = () => (x = (x * 48271) % 2147483647) / 2147483647,
        pick = <T>(rows: T[]) => rows[Math.floor(random() * rows.length)]!;
      const s = await shop(30),
        store = s.books(s.local),
        remote = s.remote,
        cash = remote.roleAccount("cash").id;
      const items = [...remote.items.values()].slice(0, 3),
        customers = [...remote.people.values()].filter(p => p.kind === "customer").slice(0, 3),
        dates = ["2026-12-03", "2026-12-09", "2026-12-15", remote.today];
      let no = 9000,
        steps = 0,
        sent = 0;
      const check = () => {
        steps++;
        const kept = project(s.local.getSnapshot()),
          fresh = project({ ...s.local.getSnapshot() });
        expect(picture(kept.book)).toEqual(picture(fresh.book));
        expect([...kept.unapplied]).toEqual([...fresh.unapplied]);
        expect([...kept.held]).toEqual([...fresh.held]);
        expect(picture(store.getSnapshot())).toEqual(picture(fresh.book));
      };
      /** The server takes the first waiting change, or refuses it, and answers with every entry it altered. */
      const answer = async (pull: boolean) => {
        const item = [...s.local.getSnapshot().outbox]
          .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.op_id.localeCompare(b.op_id))
          .find(i => i.status !== "rejected");
        if (!item) return;
        const before = new Map(bookPage(remote).entries.map(e => [e.id, JSON.stringify(e)])),
          p = (item.args.p ?? {}) as Draft,
          id = p.id ?? String(item.args.p_id);
        let refused = false;
        try {
          const input = inputFromSql(p.input);
          if (item.fn === "post_entry")
            remote.post({ ...p, input } as Draft, { no: no++, created_at: item.created_at });
          else if (item.fn === "update_entry") remote.update(id, { date: p.date, memo: p.memo, input });
          else if (item.fn === "delete_entry") remote.remove(id);
          else if (item.fn === "restore_entry") remote.restore(id);
        } catch {
          refused = true;
        }
        const rows = bookPage(remote).entries.filter(
          (e: ServerEntry) => before.get(e.id) !== JSON.stringify(e),
        );
        await s.local.update(state => {
          const mine = state.outbox.find(i => i.op_id === item.op_id)!;
          if (refused) {
            mine.status = "rejected";
            mine.error = { code: "test", message: "Refused", retryable: false };
            persistProjection(state);
            return;
          }
          state.outbox = state.outbox.filter(i => i.op_id !== item.op_id);
          sent++;
          applyPage(state, {
            ...bookPage(remote),
            cursor: state.meta.cursor + 1,
            more: false,
            accounts: [],
            people: [],
            items: [],
            bills: [],
            entries: pull ? rows : rows.filter(e => e.id === id),
          } as PullPage);
        });
      };
      check();
      for (let i = 0; i < 120; i++) {
        const live = [...store.getSnapshot()!.entries.values()],
          roll = random();
        try {
          if (roll < 0.35)
            await store.post({
              id: uid(),
              kind: "sale",
              date: pick(dates),
              input: {
                ...(random() < 0.5 ? { money_account_id: cash } : { person_id: pick(customers).id }),
                items: [
                  {
                    item_id: pick(items).id,
                    qtyMilli: 1000 * (1 + Math.floor(random() * 3)),
                    unit_price: 10000 + Math.floor(random() * 9000),
                  },
                ],
              },
            } as Draft);
          else if (roll < 0.45)
            await store.post({
              id: uid(),
              kind: "purchase",
              date: pick(dates),
              input: {
                money_account_id: cash,
                items: [
                  { item_id: pick(items).id, qtyMilli: 5000, unit_cost: 5000 + Math.floor(random() * 3000) },
                ],
              },
            } as Draft);
          else if (roll < 0.55)
            await store.remove(pick(live.filter(e => !e.deleted_at && e.kind !== "close")).id);
          else if (roll < 0.62) {
            const gone = live.filter(e => e.deleted_at);
            if (gone.length) await store.restore(pick(gone).id);
          } else if (roll < 0.7) {
            const e = pick(live.filter(e => !e.deleted_at && e.kind === "sale"));
            await store.update(e.id, { date: pick(dates), memo: `Changed ${i}`, input: e.input });
          } else if (roll < 0.75) {
            const item = pick(items);
            await store.saveDetails("save_item", item.id, store.getSnapshot()!.items.get(item.id)!, {
              sale_price: 100 * Math.floor(random() * 900),
            });
            const change = s.local.getSnapshot().outbox.at(-1)!;
            if (random() < 0.5)
              await s.local.update(state => {
                state.outbox = state.outbox.filter(o => o.op_id !== change.op_id);
                persistProjection(state);
              });
          } else await answer(random() < 0.7);
        } catch (error) {
          expect((error as Error).name).toMatch(/EngineError|AppError|Error/);
        }
        check();
      }
      expect(steps).toBe(121);
      expect(sent).toBeGreaterThan(5);
      const again = await s.open();
      expect(sorted(again.getSnapshot())).toEqual(sorted(s.local.getSnapshot()));
    },
    60_000,
  );
});

// Step 3, part 1 (2 Jan 2027): one save the server cannot finish must not hold back the others.
// The real sync code and the real SQL. Only the answers on the way back are made to fail, in the shape PostgREST gives them.
import "fake-indexeddb/auto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { fixture, rpc, uid, type Fixture } from "./fixture";
import { engineRows } from "./engine-fixture";
import { BookStore, contentOf } from "../src/data/book-store";
import { heldItems, ordered } from "../src/data/outbox";
import { openLocalStore, type LocalStore } from "../src/data/store";
import { appError, SupabaseTransport } from "../src/data/supabase";
import { Sync, TRIES } from "../src/data/sync";
import type { ServerEntry } from "../src/data/types";
import type { Draft } from "../src/engine/types";

type Args = Record<string, unknown>;
type Answer = { data: unknown; error: unknown; status: number };
/** What the way to the server does with a request: nothing (undefined), or an answer of its own. */
type Road = (fn: string, args: Args, real: () => Promise<Answer>) => Promise<Answer> | undefined;

const fails = (status: number, error: unknown): Answer => ({ data: null, error, status });
const timeout = () =>
  fails(500, {
    code: "57014",
    details: null,
    hint: null,
    message: "canceling statement due to statement timeout",
  });
const conflicts = {
  "lock timeout": ["55P03", "canceling statement due to lock timeout"],
  deadlock: ["40P01", "deadlock detected"],
  serialization: ["40001", "could not serialize access due to concurrent update"],
} as const;
/** Everything that means "the internet or the whole server is away", not "this save is bad". */
const outages: Record<string, () => Answer> = {
  "no answer": () => fails(0, { code: "", details: "", hint: "", message: "TypeError: Failed to fetch" }),
  "bad gateway": () => fails(502, { message: "<html><h1>502 Bad Gateway</h1></html>" }),
  "gateway timeout": () => fails(504, { message: "The upstream server is timing out" }),
  "too many requests": () => fails(429, { message: "Too many requests" }),
  "API cannot reach the database": () =>
    fails(503, { code: "PGRST001", message: "Database client error. Retrying the connection." }),
  "no free database connection": () =>
    fails(504, { code: "PGRST003", message: "Timed out acquiring connection from connection pool." }),
  "database restarting": () => fails(503, { code: "57P03", message: "the database system is starting up" }),
  "database full, read-only": () =>
    fails(405, { code: "25006", message: "cannot execute INSERT in a read-only transaction" }),
};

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

/** One shop on the real SQL. `road` can be changed at any time to break the way to the server. */
async function shop() {
  const org = await rpc<string>(f.db, "create_organization", `Stuck ${uid()}`, "Owner"),
    rows = await engineRows({ ...f, org });
  const cash = rows.accounts.find(a => a.role === "cash")!.id,
    income = rows.accounts.find(a => a.code === 4010)!.id;
  const s = { road: (() => undefined) as Road, clock: Date.now(), sent: [] as { fn: string; args: Args }[] };
  const answer = async (fn: string, args: Args): Promise<Answer> => {
    const real = async (): Promise<Answer> => {
      try {
        return { data: await rpc(f.db, fn, ...Object.values(args)), error: null, status: 200 };
      } catch (e) {
        const { code, hint, message } = e as { code: string; hint: string; message: string };
        return fails(400, { code, hint, message });
      }
    };
    if (fn !== "pull_changes") s.sent.push({ fn, args: structuredClone(args) });
    return (await s.road(fn, args, real)) ?? real();
  };
  const client = {
    rpc(fn: string, args: Args) {
      const builder = { abortSignal: () => builder, then: undefined as unknown };
      // Like the real client, the request goes out when it is awaited.
      builder.then = (ok: (a: Answer) => unknown, no: (e: unknown) => unknown) =>
        answer(fn, args).then(ok, no);
      return builder;
    },
    from: () => {
      const where: string[] = [];
      const builder = {
        select: () => builder,
        eq: (_: string, v: string) => (where.push(v), builder),
        abortSignal: () => builder,
        maybeSingle: async () => ({
          data:
            (
              await f.db.query<{ row: ServerEntry }>(
                `select to_jsonb(e)||jsonb_build_object('lines',coalesce((select jsonb_agg(to_jsonb(l) order by id) from public.entry_lines l where l.entry_id=e.id),'[]')) row from public.entries e where org_id=$1 and id=$2`,
                where,
              )
            ).rows[0]?.row ?? null,
          error: null,
          status: 200,
        }),
      };
      return builder;
    },
  };
  /** A device; `name` opens the same saved data again, as after closing the app. */
  async function device(reopen?: string) {
    const name = reopen ?? `stuck-${uid()}`;
    let online = true;
    const store: LocalStore = await openLocalStore(f.userA, org, name),
      sync = new Sync(store, new SupabaseTransport(client as never), {
        online: () => online,
        now: () => s.clock,
      }),
      book = new BookStore(
        store,
        () => {},
        () => online,
      );
    const close = () => {
      sync.stop();
      book.dispose();
      store.close();
    };
    cleanup.push(close);
    if (!reopen) await sync.run();
    return {
      name,
      store,
      sync,
      book,
      close,
      net: (on: boolean) => {
        online = on;
      },
      outbox: () => ordered(store.getSnapshot().outbox),
      item: (op: string) => store.getSnapshot().outbox.find(i => i.op_id === op),
      entry: (id: string) => book.getSnapshot()!.entries.get(id),
      /** Lets time pass, half a minute at a time, as the open app does. */
      later: async (rounds: number) => {
        for (let i = 0; i < rounds; i++) {
          s.clock += 30_000;
          await sync.run();
        }
      },
    };
  }
  const sale = (amount: number, more: Partial<Draft> = {}): Draft => ({
    id: uid(),
    kind: "sale",
    date: "2020-06-15",
    memo: "",
    input: { amount, income_account_id: income, money_account_id: cash },
    ...more,
  });
  const saved = async () =>
    (
      await f.db.query<{ id: string; amount: number; edit_version: number; deleted: boolean }>(
        "select id, amount::int amount, edit_version, deleted_at is not null deleted from public.entries where org_id=$1 order by no",
        [org],
      )
    ).rows;
  return Object.assign(s, { org, cash, income, device, sale, saved });
}
const op = (args: Args) => {
  const p = (args.p ?? {}) as Args;
  return String(p.op_id ?? p.id ?? args.p_op_id);
};

describe("a save that always times out", () => {
  it("goes to review after a few tries; independent work goes on and dependent work waits for it", async () => {
    const s = await shop(),
      d = await s.device(),
      ali = uid();
    const stuck = ali,
      credit = s.sale(20000, { input: { amount: 20000, income_account_id: s.income, person_id: ali } }),
      cash = s.sale(30000);
    s.road = (_fn, args) => (op(args) === stuck ? Promise.resolve(timeout()) : undefined);
    await d.book.addPerson({ id: ali, name: "Ali", kind: "customer", phone: "0300" });
    await d.book.post(credit);
    await d.book.post(cash);
    await d.sync.run();
    // One failure proves nothing yet: nothing is refused and nothing has overtaken it.
    expect(d.outbox().map(i => i.status)).toEqual(["queued", "queued", "queued"]);
    expect(await s.saved()).toEqual([]);
    // The server answers, so the shop is not told that it is offline.
    expect(d.sync.status.getSnapshot()).toEqual({ state: "waiting", pending: 3, rejected: 0 });
    await d.later(10);
    expect(s.sent.filter(c => op(c.args) === stuck)).toHaveLength(TRIES);
    expect(TRIES).toBeLessThanOrEqual(5);
    expect(d.item(stuck)).toMatchObject({
      status: "rejected",
      args: { p: { id: ali, name: "Ali", phone: "0300" } },
      error: {
        code: "server",
        message:
          "The server could not finish saving this after several tries. It is safe on this device. Try again in a few minutes",
      },
    });
    expect(heldItems(d.outbox(), d.store.getSnapshot())).toEqual(new Set([credit.id]));
    expect(s.sent.some(c => op(c.args) === credit.id)).toBe(false);
    expect((await s.saved()).map(e => e.id)).toEqual([cash.id]);
    // The server recovers: one tap sends it again, and what waited follows by itself.
    s.road = () => undefined;
    await d.book.retryChange(stuck);
    await d.sync.run();
    expect(d.outbox()).toEqual([]);
    expect((await s.saved()).map(e => [e.id, e.amount])).toEqual([
      [cash.id, 30000],
      [credit.id, 20000],
    ]);
  });

  it("an edit that times out keeps what was typed, holds later changes to that entry only, and can be posted again", async () => {
    const s = await shop(),
      d = await s.device(),
      old = s.sale(10000);
    await d.book.post(old);
    await d.sync.run();
    s.road = fn => (fn === "update_entry" ? Promise.resolve(timeout()) : undefined);
    const typed = { ...old, memo: "Corrected", input: { ...(old.input as object), amount: 12500 } };
    await d.book.saveEdit(old.id, typed, contentOf(d.entry(old.id)!));
    await d.book.remove(old.id);
    const next = s.sale(500);
    await d.book.post(next);
    await d.later(10);
    const [edit, removal] = d.outbox();
    expect(edit).toMatchObject({ fn: "update_entry", status: "rejected", error: { code: "server" } });
    expect(removal).toMatchObject({ fn: "delete_entry", status: "queued" });
    expect(d.outbox()).toHaveLength(2);
    expect((await s.saved()).map(e => [e.id, e.amount, e.deleted])).toEqual([
      [old.id, 10000, false],
      [next.id, 500, false],
    ]);
    s.road = () => undefined;
    await d.book.retryRejected(edit!.op_id, typed);
    await d.sync.run();
    expect(d.outbox()).toEqual([]);
    expect((await s.saved())[0]).toEqual({ id: old.id, amount: 12500, edit_version: 3, deleted: true });
  });

  it.each(["the same", "another"])(
    "posting %s amount again after the timeouts does not undo what another device changed meanwhile",
    async which => {
      const s = await shop(),
        a = await s.device(),
        b = await s.device(),
        old = s.sale(10000),
        amount = (n: number) => ({ ...(old.input as object), amount: n });
      await a.book.post(old);
      await a.sync.run();
      await b.sync.run();
      s.road = fn => (fn === "update_entry" ? Promise.resolve(timeout()) : undefined);
      const typed = { ...old, memo: "Corrected", input: amount(12500) };
      await a.book.saveEdit(old.id, typed, contentOf(a.entry(old.id)!));
      await a.later(TRIES + 1);
      s.road = () => undefined;
      await b.book.saveEdit(old.id, { ...old, date: "2020-06-14" }, contentOf(b.entry(old.id)!));
      await b.sync.run();
      const again = which === "another" ? { ...typed, input: amount(13000) } : typed;
      await a.book.retryRejected(a.outbox()[0]!.op_id, again);
      await a.later(3);
      expect(a.outbox()).toEqual([]);
      expect(a.entry(old.id)).toMatchObject({
        amount: which === "another" ? 13000 : 12500,
        memo: "Corrected",
        date: "2020-06-14",
        pending: false,
      });
    },
  );

  it("two stuck saves in a row both make way for the rest", async () => {
    const s = await shop(),
      d = await s.device(),
      bad = [s.sale(1), s.sale(2)],
      good = [s.sale(3), s.sale(4)];
    s.road = (_fn, args) => (bad.some(b => b.id === op(args)) ? Promise.resolve(timeout()) : undefined);
    for (const x of [...bad, ...good]) await d.book.post(x);
    await d.later(20);
    expect(d.outbox().map(i => [i.op_id, i.status])).toEqual(bad.map(b => [b.id, "rejected"]));
    expect((await s.saved()).map(e => e.id)).toEqual(good.map(g => g.id));
  });
});

describe("a real outage", () => {
  it.each(Object.entries(outages))("%s: nothing is refused and the order stays", async (_, outage) => {
    const s = await shop(),
      d = await s.device(),
      sales = [s.sale(100), s.sale(200), s.sale(300)];
    for (const x of sales) await d.book.post(x);
    // Reading still works in the first half, so only the saves meet the outage. Then everything is away.
    s.road = fn => (fn === "pull_changes" ? undefined : Promise.resolve(outage()));
    await d.later(30);
    s.road = () => Promise.resolve(outage());
    await d.later(30);
    expect(d.outbox().map(i => [i.op_id, i.status, i.error])).toEqual(
      sales.map(x => [x.id, "queued", undefined]),
    );
    expect(s.sent.every(c => op(c.args) === sales[0]!.id)).toBe(true);
    s.road = () => undefined;
    await d.later(1);
    expect(d.outbox()).toEqual([]);
    expect((await s.saved()).map(e => e.id)).toEqual(sales.map(x => x.id));
  });

  it("an outage between the tries does not count as a try", async () => {
    const s = await shop(),
      d = await s.device(),
      x = s.sale(100);
    await d.book.post(x);
    s.road = fn => (fn === "post_entry" ? Promise.resolve(timeout()) : undefined);
    await d.later(TRIES - 1);
    s.road = fn => (fn === "post_entry" ? Promise.resolve(outages["bad gateway"]!()) : undefined);
    await d.later(20);
    expect(d.item(x.id)?.status).toBe("queued");
    s.road = () => undefined;
    await d.later(1);
    expect((await s.saved()).map(e => e.id)).toEqual([x.id]);
  });
});

it("a save that fails once and then works is saved once, in its place", async () => {
  const s = await shop(),
    d = await s.device(),
    [first, second] = [s.sale(100), s.sale(200)];
  let failed = 0;
  s.road = fn => (fn === "post_entry" && !failed++ ? Promise.resolve(timeout()) : undefined);
  await d.book.post(first!);
  await d.book.post(second!);
  await d.sync.run();
  expect(d.outbox()).toHaveLength(2);
  s.clock += 1000;
  await d.sync.run();
  expect(d.outbox()).toEqual([]);
  expect((await s.saved()).map(e => e.id)).toEqual([first!.id, second!.id]);
});

it.each(Object.entries(conflicts))(
  "a %s is someone else in the way: it is tried until it works, never refused",
  async (_, [code, message]) => {
    const s = await shop(),
      d = await s.device(),
      sales = [s.sale(100), s.sale(200)];
    for (const x of sales) await d.book.post(x);
    s.road = fn =>
      fn === "post_entry" ? Promise.resolve(fails(500, { code, hint: null, message })) : undefined;
    await d.later(TRIES * 4);
    expect(d.outbox().map(i => [i.op_id, i.status])).toEqual(sales.map(x => [x.id, "queued"]));
    s.road = () => undefined;
    await d.later(1);
    expect((await s.saved()).map(e => e.id)).toEqual(sales.map(x => x.id));
  },
);

describe("closing the app in the middle", () => {
  it("does not start the tries again from zero", async () => {
    const s = await shop(),
      bad = s.sale(100),
      good = s.sale(200);
    let d = await s.device();
    await d.book.post(bad);
    await d.book.post(good);
    s.road = (_fn, args) => (op(args) === bad.id ? Promise.resolve(timeout()) : undefined);
    for (let opened = 0; opened < TRIES; opened++) {
      await d.later(1);
      d.close();
      d = await s.device(d.name);
    }
    await d.later(2);
    expect(s.sent.filter(c => op(c.args) === bad.id)).toHaveLength(TRIES);
    expect(d.item(bad.id)).toMatchObject({ status: "rejected", error: { code: "server" } });
    expect((await s.saved()).map(e => e.id)).toEqual([good.id]);
  });

  it("while the server was saving: the same request goes out again and there is one entry", async () => {
    const s = await shop(),
      x = s.sale(100);
    let d = await s.device();
    await d.book.post(x);
    let reached!: () => void;
    let closing!: () => void;
    const posted = new Promise<void>(r => (reached = r)),
      closed = new Promise<void>(r => (closing = r));
    // The server saves it, but the app is closed before the answer comes.
    s.road = (fn, _args, real) =>
      fn === "post_entry"
        ? real().then(() => {
            reached();
            return closed.then(() => timeout());
          })
        : undefined;
    void d.sync.run();
    await posted;
    d.close();
    closing();
    s.road = () => undefined;
    d = await s.device(d.name);
    expect(d.outbox()).toMatchObject([{ op_id: x.id }]);
    await d.sync.run();
    expect(d.outbox()).toEqual([]);
    expect((await s.saved()).map(e => [e.id, e.amount])).toEqual([[x.id, 100]]);
    expect(d.entry(x.id)).toMatchObject({ no: 1, pending: false });
  });
});

describe("trying again never posts twice", () => {
  it("a lost answer, then only timeouts: the entry is already on the server, so there is nothing to review", async () => {
    const s = await shop(),
      d = await s.device(),
      x = s.sale(100);
    await d.book.post(x);
    await d.book.saveEdit(x.id, { ...x, memo: "Paid" }, contentOf(d.entry(x.id)!));
    let tries = 0;
    s.road = (fn, _args, real) =>
      fn !== "post_entry"
        ? undefined
        : tries++
          ? Promise.resolve(timeout())
          : real().then(() => outages["no answer"]!());
    await d.later(TRIES + 3);
    expect(d.outbox()).toEqual([]);
    expect(await s.saved()).toEqual([{ id: x.id, amount: 100, edit_version: 2, deleted: false }]);
    expect(d.entry(x.id)).toMatchObject({ pending: false, memo: "Paid" });
  });

  it("post again after the timeouts keeps the id, with the same or a changed amount", async () => {
    const s = await shop(),
      d = await s.device(),
      same = s.sale(100),
      changed = s.sale(200);
    s.road = fn => (fn === "post_entry" ? Promise.resolve(timeout()) : undefined);
    await d.book.post(same);
    await d.book.post(changed);
    await d.later(20);
    expect(d.outbox().map(i => i.status)).toEqual(["rejected", "rejected"]);
    s.road = () => undefined;
    await d.book.retryRejected(same.id, same);
    await d.book.retryRejected(changed.id, {
      ...changed,
      input: { ...(changed.input as object), amount: 250 },
    });
    await d.sync.run();
    expect(d.outbox()).toEqual([]);
    expect((await s.saved()).map(e => [e.id, e.amount])).toEqual([
      [same.id, 100],
      [changed.id, 250],
    ]);
  });

  it("a try that was saved after all becomes an edit when it is posted again with another amount", async () => {
    const s = await shop(),
      d = await s.device(),
      x = s.sale(100),
      fixed = { ...x, input: { ...(x.input as object), amount: 150 } };
    s.road = fn => (fn === "post_entry" ? Promise.resolve(timeout()) : undefined);
    await d.book.post(x);
    await d.later(TRIES + 1);
    expect(d.item(x.id)?.status).toBe("rejected");
    // An early try reached the books late, unseen by this device.
    await rpc(f.db, "post_entry", s.org, d.item(x.id)!.args.p);
    s.road = () => undefined;
    await d.book.retryRejected(x.id, fixed);
    await d.sync.run();
    expect(d.item(x.id)).toMatchObject({ status: "rejected", error: { code: "idempotency" } });
    await d.book.retryRejected(x.id, fixed);
    await d.sync.run();
    expect(d.outbox()).toEqual([]);
    expect(await s.saved()).toEqual([{ id: x.id, amount: 150, edit_version: 2, deleted: false }]);
  });

  it("a try that was saved after all and then deleted elsewhere is posted as a new entry, as asked", async () => {
    const s = await shop(),
      d = await s.device(),
      x = s.sale(100);
    s.road = fn => (fn === "post_entry" ? Promise.resolve(timeout()) : undefined);
    await d.book.post(x);
    await d.later(TRIES + 1);
    await rpc(f.db, "post_entry", s.org, d.item(x.id)!.args.p);
    await rpc(f.db, "delete_entry", s.org, x.id, 1, uid());
    s.road = () => undefined;
    await d.sync.run();
    await d.book.retryRejected(x.id, x);
    await d.sync.run();
    expect(d.outbox()).toEqual([]);
    expect((await s.saved()).map(e => [e.amount, e.deleted])).toEqual([
      [100, true],
      [100, false],
    ]);
  });

  it("an ordinary refusal after a lost answer keeps the id too", async () => {
    const s = await shop(),
      d = await s.device(),
      x = s.sale(100);
    let tries = 0;
    s.road = fn =>
      fn !== "post_entry"
        ? undefined
        : Promise.resolve(
            tries++
              ? fails(400, { code: "P0001", hint: "mfa", message: "Verify your sign-in code" })
              : outages["no answer"]!(),
          );
    await d.book.post(x);
    await d.later(3);
    expect(d.item(x.id)).toMatchObject({ status: "rejected", error: { code: "mfa" } });
    s.road = () => undefined;
    expect(await d.book.retryRejected(x.id, x)).toBe(x.id);
    await d.sync.run();
    expect((await s.saved()).map(e => e.id)).toEqual([x.id]);
  });

  it("reopening the books again with the same request reopens one closing, not two", async () => {
    const s = await shop(),
      d = await s.device();
    await rpc(f.db, "close_books", s.org, "2020-03-31", uid());
    await rpc(f.db, "close_books", s.org, "2020-06-30", uid());
    let tries = 0;
    s.road = (fn, _args, real) =>
      fn !== "reopen_books"
        ? undefined
        : tries++
          ? Promise.resolve(timeout())
          : real().then(() => outages["no answer"]!());
    const reopen = await d.book.write("reopen_books");
    await d.later(TRIES + 3);
    expect(d.item(reopen)).toMatchObject({ status: "rejected", error: { code: "server" } });
    s.road = () => undefined;
    await d.book.retryChange(reopen);
    await d.sync.run();
    expect(d.outbox()).toEqual([]);
    expect(d.book.getSnapshot()!.organization.lock_date).toBe("2020-03-31");
  });
});

describe("what an answer means", () => {
  it.each([
    ["57014 behind any status", { code: "57014", message: "canceling statement" }, 504, "server"],
    ["an internal error", { code: "XX000", message: "internal error" }, 500, "server"],
    ["lock timeout", { code: "55P03", message: "lock" }, 500, "busy"],
    ["deadlock", { code: "40P01", message: "deadlock detected" }, 500, "busy"],
    ["too many connections", { code: "53300", message: "sorry, too many clients" }, 503, "network"],
    ["a gateway page", { message: "<html>502</html>" }, 502, "network"],
  ])("%s", (_, error, status, code) => {
    expect(appError(error, status)).toMatchObject({ code, retryable: true });
  });
  it("words inside a database error do not make it a lost connection", () => {
    expect(
      appError({ code: "22P02", message: 'invalid input syntax for type uuid: "network"' }, 400),
    ).toMatchObject({ code: "22P02", retryable: false });
  });
});

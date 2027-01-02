// Step 3, part 1 (2 Jan 2027): one save the server cannot finish must not hold back the others.
// The real sync code and the real SQL. Only the answers on the way back are made to fail, in the shape PostgREST gives them.
import "fake-indexeddb/auto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { fixture, rpc, uid, type Fixture } from "./fixture";
import { signIn } from "./setup";
import { engineRows } from "./engine-fixture";
import { BookStore, contentOf } from "../src/data/book-store";
import { heldItems, ordered } from "../src/data/outbox";
import { openLocalStore, type LocalStore } from "../src/data/store";
import { appError, SupabaseTransport } from "../src/data/supabase";
import { LATER, Sync, TRIES } from "../src/data/sync";
import type { ServerEntry } from "../src/data/types";
import type { Draft } from "../src/engine/types";
import { object } from "../src/engine/validation";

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
  // One person can have up to 5 businesses.
  await signIn(f.db, uid());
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
          "The server could not save this yet. It is safe on this device and counted here. The app keeps trying by itself",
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

describe("a save the server could not finish stays in the books and comes back by itself", () => {
  /** What the cash account shows on this device. */
  const inCash = (d: { book: BookStore }, cash: string) =>
    [...d.book.getSnapshot()!.lines.values()]
      .flat()
      .filter(l => l.account_id === cash)
      .reduce((n, l) => n + l.debit - l.credit, 0);
  const rounds = LATER / 30_000;

  it("the trial: only saves time out for 10 minutes while 12 cash sales are made", async () => {
    const s = await shop(),
      d = await s.device(),
      sales: Draft[] = [];
    // As on the live server: a save runs for 8 seconds and is then stopped.
    s.road = fn => {
      if (fn === "pull_changes") return undefined;
      s.clock += 8_000;
      return Promise.resolve(timeout());
    };
    const end = s.clock + 10 * 60_000;
    let total = 0;
    for (let sold = 0; s.clock < end;) {
      // A sale about every 45 seconds. The app tries again when a pause ends, not on a fixed beat.
      if (sales.length < 12 && s.clock >= sold) {
        sold = s.clock + 40_000;
        const x = s.sale(1000 + sales.length);
        sales.push(x);
        total += 1000 + sales.length - 1;
        await d.book.post(x);
      }
      s.clock += 5_000;
      await d.sync.run();
      // Nothing ever leaves the day's totals, and nothing is lost.
      expect(inCash(d, s.cash)).toBe(total);
      expect(d.outbox()).toHaveLength(sales.length);
    }
    const aside = d.outbox().filter(i => i.status === "rejected");
    expect(aside.length).toBeGreaterThanOrEqual(4);
    expect(d.sync.status.getSnapshot()).toMatchObject({
      rejected: aside.length,
      pending: 12 - aside.length,
    });
    expect(await s.saved()).toEqual([]);
    // The server is well again. Nobody touches anything.
    s.road = () => undefined;
    await d.later(rounds + 1);
    expect(d.outbox()).toEqual([]);
    const saved = await s.saved();
    expect(saved.map(e => [e.id, e.amount]).sort()).toEqual(
      sales.map(x => [x.id, object(x.input).amount]).sort(),
    );
    expect(inCash(d, s.cash)).toBe(total);
    expect([...d.book.getSnapshot()!.entries.values()].filter(e => e.pending)).toEqual([]);
  });

  it("is tried again after a long pause, behind other work, with the same request", async () => {
    const s = await shop(),
      d = await s.device(),
      bad = s.sale(100);
    await d.book.post(bad);
    s.road = (_fn, args) => (op(args) === bad.id ? Promise.resolve(timeout()) : undefined);
    await d.later(TRIES + 1);
    expect(d.item(bad.id)?.status).toBe("rejected");
    const first = s.sent[0]!.args;
    s.sent.length = 0;
    await d.later(rounds - 4);
    // Not before its time, also when the person presses "Sync now".
    await d.sync.retryNow();
    expect(s.sent).toEqual([]);
    const next = [s.sale(200), s.sale(300)];
    s.clock += LATER;
    for (const x of next) await d.book.post(x);
    await d.sync.run();
    expect(s.sent.map(c => op(c.args))).toEqual([...next.map(x => x.id), bad.id]);
    expect(s.sent[2]!.args).toEqual(first);
    // One more failure is one more long pause, not five quick tries.
    await d.later(rounds - 4);
    expect(s.sent).toHaveLength(3);
    s.road = () => undefined;
    await d.later(5);
    expect(d.outbox()).toEqual([]);
    expect((await s.saved()).map(e => e.amount)).toEqual([200, 300, 100]);
  });

  it("is tried again when the app opens", async () => {
    const s = await shop(),
      bad = s.sale(100);
    let d = await s.device();
    await d.book.post(bad);
    s.road = fn => (fn === "post_entry" ? Promise.resolve(timeout()) : undefined);
    await d.later(TRIES + 1);
    expect(d.item(bad.id)?.status).toBe("rejected");
    d.close();
    s.road = () => undefined;
    d = await s.device(d.name);
    expect(d.entry(bad.id)).toMatchObject({ amount: 100, pending: true });
    await d.sync.run();
    expect(d.outbox()).toEqual([]);
    expect((await s.saved()).map(e => e.id)).toEqual([bad.id]);
  });

  it("what needs it counts too, is not sent before it, and follows it by itself", async () => {
    const s = await shop(),
      d = await s.device(),
      ali = uid(),
      credit = s.sale(20000, { input: { amount: 20000, income_account_id: s.income, person_id: ali } });
    s.road = fn => (fn === "save_person" ? Promise.resolve(timeout()) : undefined);
    await d.book.addPerson({ id: ali, name: "Ali", kind: "customer", phone: "" });
    await d.book.post(credit);
    await d.later(TRIES + 1);
    expect(d.item(ali)?.status).toBe("rejected");
    expect(d.book.getSnapshot()!.people.get(ali)?.name).toBe("Ali");
    expect(d.entry(credit.id)).toMatchObject({ amount: 20000, pending: true });
    // New work for the same customer is taken as well.
    const more = s.sale(500, { input: { amount: 500, income_account_id: s.income, person_id: ali } });
    await d.book.post(more);
    await d.later(2);
    expect(s.sent.some(c => c.fn === "post_entry")).toBe(false);
    s.road = () => undefined;
    await d.later(rounds + 1);
    expect(d.outbox()).toEqual([]);
    expect((await s.saved()).map(e => e.id)).toEqual([credit.id, more.id]);
  });

  it("a later refusal by the books is a refusal: it leaves the totals and is not tried again", async () => {
    const s = await shop(),
      d = await s.device(),
      x = s.sale(100);
    await d.book.post(x);
    s.road = fn => (fn === "post_entry" ? Promise.resolve(timeout()) : undefined);
    await d.later(TRIES + 1);
    expect(inCash(d, s.cash)).toBe(100);
    await rpc(f.db, "close_books", s.org, "2020-06-30", uid());
    s.road = () => undefined;
    s.sent.length = 0;
    await d.later(rounds + 1);
    expect(d.item(x.id)).toMatchObject({ status: "rejected", error: { code: "date_locked" } });
    expect(inCash(d, s.cash)).toBe(0);
    await d.later(rounds * 3);
    expect(s.sent).toHaveLength(1);
  });

  it("an outage during the later try changes nothing, and it is tried again when the internet is back", async () => {
    const s = await shop(),
      d = await s.device(),
      x = s.sale(100);
    await d.book.post(x);
    s.road = fn => (fn === "post_entry" ? Promise.resolve(timeout()) : undefined);
    await d.later(TRIES + 1);
    for (const outage of [outages["bad gateway"]!, () => fails(400, { code: "55P03", message: "lock" })]) {
      s.road = fn => (fn === "post_entry" ? Promise.resolve(outage()) : undefined);
      await d.later(rounds + 1);
      expect(d.item(x.id)).toMatchObject({ status: "rejected", error: { code: "server" } });
      expect(inCash(d, s.cash)).toBe(100);
    }
    s.road = () => undefined;
    await d.later(2);
    expect((await s.saved()).map(e => e.id)).toEqual([x.id]);
  });

  it("an edit that was set aside shows the new amount and never undoes another device's change", async () => {
    const s = await shop(),
      a = await s.device(),
      b = await s.device(),
      old = s.sale(10000),
      amount = (n: number) => ({ ...(old.input as object), amount: n });
    await a.book.post(old);
    await a.sync.run();
    await b.sync.run();
    s.road = fn => (fn === "update_entry" ? Promise.resolve(timeout()) : undefined);
    await a.book.saveEdit(old.id, { ...old, input: amount(12500) }, contentOf(a.entry(old.id)!));
    await a.later(TRIES + 1);
    expect(a.entry(old.id)).toMatchObject({ amount: 12500, pending: true });
    s.road = () => undefined;
    await b.book.saveEdit(old.id, { ...old, date: "2020-06-14" }, contentOf(b.entry(old.id)!));
    await b.sync.run();
    await a.later(rounds + 1);
    expect(a.outbox()).toEqual([]);
    expect(a.entry(old.id)).toMatchObject({ amount: 12500, date: "2020-06-14", pending: false });
  });

  it("the person can still change it or throw it away, but not while it is on its way", async () => {
    const s = await shop(),
      d = await s.device(),
      [x, y] = [s.sale(100), s.sale(200)];
    await d.book.post(x);
    await d.book.post(y);
    s.road = fn => (fn === "post_entry" ? Promise.resolve(timeout()) : undefined);
    await d.later(TRIES * 3);
    expect(d.outbox().map(i => i.status)).toEqual(["rejected", "rejected"]);
    let free!: () => void, out!: () => void;
    const open = new Promise<void>(r => (free = r)),
      sent = new Promise<void>(r => (out = r));
    // The server saves the first and is slow to say so.
    s.road = (fn, args, real) =>
      op(args) === x.id ? real().then(a => (out(), open.then(() => a))) : undefined;
    const hands = d.sync.keepStill(y.id);
    s.clock += LATER;
    const run = d.sync.run();
    await sent;
    const changed = { ...x, input: { ...(x.input as object), amount: 150 } };
    await expect(d.book.retryRejected(x.id, changed)).rejects.toThrow("being sent again right now");
    await expect(d.book.discardRejected(x.id)).rejects.toThrow("being sent again right now");
    // It stays in the list meanwhile, and in the totals.
    expect(d.sync.status.getSnapshot()).toMatchObject({ pending: 0, rejected: 2 });
    expect(inCash(d, s.cash)).toBe(300);
    free();
    await run;
    // The one the person has open is left alone.
    expect(d.outbox().map(i => i.op_id)).toEqual([y.id]);
    await d.book.retryRejected(y.id, { ...y, input: { ...(y.input as object), amount: 250 } });
    hands();
    expect(inCash(d, s.cash)).toBe(350);
    await d.sync.run();
    expect((await s.saved()).map(e => [e.id, e.amount])).toEqual([
      [x.id, 100],
      [y.id, 250],
    ]);
    expect(inCash(d, s.cash)).toBe(350);
  });

  it("closing the app during the later try, then opening it offline, leaves it in the list and the totals", async () => {
    const s = await shop(),
      x = s.sale(100);
    let d = await s.device();
    await d.book.post(x);
    s.road = fn => (fn === "post_entry" ? Promise.resolve(timeout()) : undefined);
    await d.later(TRIES + 1);
    let out!: () => void;
    const sent = new Promise<void>(r => (out = r));
    let drop!: () => void;
    const gone = new Promise<void>(r => (drop = r));
    s.road = fn => (fn === "post_entry" ? (out(), gone.then(() => timeout())) : undefined);
    s.clock += LATER;
    void d.sync.run();
    await sent;
    d.close();
    drop();
    d = await s.device(d.name);
    d.net(false);
    await d.sync.run();
    expect(d.item(x.id)).toMatchObject({ status: "rejected", error: { code: "server" } });
    expect(inCash(d, s.cash)).toBe(100);
    await d.book.discardRejected(x.id);
    expect(inCash(d, s.cash)).toBe(0);
  });

  /** A shop with one item for sale; `stocked` of it bought and saved. */
  async function lamps(stocked = 0) {
    const s = await shop(),
      d = await s.device(),
      lamp = uid();
    const entry = (kind: Draft["kind"], qty: number, more: Record<string, unknown> = {}): Draft => ({
      id: uid(),
      kind,
      date: "2020-06-15",
      memo: "",
      input: {
        items: [
          {
            item_id: lamp,
            qtyMilli: qty * 1000,
            [kind.startsWith("purchase") ? "unit_cost" : "unit_price"]: 5000,
          },
        ],
        money_account_id: s.cash,
        ...more,
      },
    });
    await d.book.addItem({
      id: lamp,
      name: "Lamp",
      unit: "pcs",
      sale_price: 10000,
      income_account_id: s.income,
    });
    if (stocked) await d.book.post(entry("purchase", stocked));
    await d.sync.run();
    expect(d.outbox()).toEqual([]);
    return { s, d, lamp, entry };
  }
  const stops = (s: { road: Road }, id: string) => {
    s.road = (_fn, args) => (op(args) === id ? Promise.resolve(timeout()) : undefined);
  };
  type Lamps = Awaited<ReturnType<typeof lamps>>;
  it.each<[string, number, Draft["kind"], number, Draft["kind"]]>([
    ["a sale of goods whose purchase is set aside", 0, "purchase", 2, "sale"],
    ["goods sent back whose purchase is set aside", 0, "purchase", 2, "purchase_return"],
    ["a counter return of a sale that is set aside", 5, "sale", 2, "sale_return"],
  ])("%s keeps counting and goes out after it", async (_, stocked, firstKind, qty, nextKind) => {
    const { s, d, entry } = await lamps(stocked),
      first = entry(firstKind, qty),
      next = entry(nextKind, 1);
    stops(s, first.id);
    await d.book.post(first);
    await d.later(TRIES + 3);
    expect(d.item(first.id)).toMatchObject({ status: "rejected", error: { code: "server" } });
    await d.book.post(next);
    const total = inCash(d, s.cash);
    await d.sync.run();
    // The server refused it, because it does not have the first one yet. That is not the shop's mistake.
    expect(d.item(next.id)).toMatchObject({ status: "queued", waits_for: first.id });
    expect(d.item(next.id)).not.toHaveProperty("error");
    expect(inCash(d, s.cash)).toBe(total);
    const tries = s.sent.length;
    await d.later(2);
    expect(s.sent).toHaveLength(tries);
    s.road = () => undefined;
    await d.later(rounds + 1);
    expect(d.outbox()).toEqual([]);
    expect(inCash(d, s.cash)).toBe(total);
    expect((await s.saved()).map(e => e.id).slice(-2)).toEqual([first.id, next.id]);
  });
  it("a return of a sale whose change is set aside keeps counting and goes out after it", async () => {
    const { s, d, entry } = await lamps(5),
      sold = entry("sale", 1);
    await d.book.post(sold);
    await d.sync.run();
    s.road = fn => (fn === "update_entry" ? Promise.resolve(timeout()) : undefined);
    await d.book.saveEdit(sold.id, { ...sold, input: entry("sale", 3).input }, contentOf(d.entry(sold.id)!));
    await d.later(TRIES + 3);
    const back = entry("sale_return", 3, { sale_id: sold.id });
    await d.book.post(back);
    await d.sync.run();
    expect(d.item(back.id)).toMatchObject({ status: "queued" });
    expect(d.entry(back.id)?.amount).toBe(15000);
    s.road = () => undefined;
    await d.later(rounds + 1);
    expect(d.outbox()).toEqual([]);
    expect(d.entry(back.id)?.amount).toBe(15000);
  });
  const afterPurchase = async ({ s, d, entry }: Lamps) => {
    const buy = entry("purchase", 2),
      sell = entry("sale", 1);
    stops(s, buy.id);
    await d.book.post(buy);
    await d.later(TRIES + 3);
    await d.book.post(sell);
    await d.sync.run();
    expect(d.item(sell.id)).toMatchObject({ waits_for: buy.id });
    return { buy, sell };
  };
  it("is refused for real once the work it waited for is discarded", async () => {
    const x = await lamps(),
      { buy, sell } = await afterPurchase(x);
    await x.d.book.discardRejected(buy.id);
    await x.d.sync.run();
    expect(x.d.item(sell.id)).toMatchObject({ status: "rejected", error: { code: "stock" } });
    expect(x.d.entry(sell.id)).toBeUndefined();
  });
  it("another item's sales do not wait, and still only one of each is saved after the app is closed", async () => {
    const x = await lamps(),
      { buy, sell } = await afterPurchase(x),
      other = x.s.sale(700);
    await x.d.book.post(other);
    await x.d.sync.run();
    expect((await x.s.saved()).map(e => e.id)).toEqual([other.id]);
    x.d.close();
    x.s.road = () => undefined;
    const again = await x.s.device(x.d.name);
    await again.sync.run();
    expect(again.outbox()).toEqual([]);
    expect((await x.s.saved()).map(e => e.id)).toEqual([other.id, buy.id, sell.id]);
  });

  it("an older change to a bill never comes last over a newer one", async () => {
    const s = await shop(),
      d = await s.device(),
      id = uid(),
      rent = [...d.book.getSnapshot()!.accounts.values()].find(a => a.code === 5020)!.id,
      bill = {
        id,
        name: "Rent",
        expense_account_id: rent,
        person_id: null,
        amount: 100,
        due_day: 1,
        starts_on: "2020-01-01",
        next_amount: null,
        next_from: null,
        note: "",
      },
      shown = () => d.book.getSnapshot()!.bills.get(id)!.amount;
    await d.book.write("save_bill", bill);
    await d.sync.run();
    s.road = fn => (fn === "save_bill" ? Promise.resolve(timeout()) : undefined);
    await d.book.write("save_bill", { ...bill, amount: 200 });
    await d.later(TRIES + 3);
    s.road = () => undefined;
    await d.book.write("save_bill", { ...bill, amount: 300 });
    await d.sync.run();
    expect(shown()).toBe(300);
    await d.later(rounds + 1);
    expect(shown()).toBe(300);
    expect(d.outbox()).toEqual([]);
    expect(d.store.getSnapshot().bills.find(b => b.id === id)!.amount).toBe(300);
  });
  it("a second change to a price after one that is set aside is not called another device's work", async () => {
    const { s, d, lamp } = await lamps(),
      now = () => d.book.getSnapshot()!.items.get(lamp)!;
    s.road = fn => (fn === "save_item" ? Promise.resolve(timeout()) : undefined);
    await d.book.saveDetails("save_item", lamp, now(), { name: "Lamp", sale_price: 12000 });
    await d.later(TRIES + 3);
    s.road = () => undefined;
    await d.book.saveDetails("save_item", lamp, now(), { name: "Lamp", sale_price: 13000 });
    await d.sync.run();
    expect(now().sale_price).toBe(13000);
    await d.later(rounds + 1);
    expect(d.outbox()).toEqual([]);
    expect(now().sale_price).toBe(13000);
  });
  it("a sale of goods waits along with their purchase from a supplier who is set aside", async () => {
    const { s, d, entry } = await lamps(),
      karim = uid();
    stops(s, karim);
    await d.book.addPerson({ id: karim, name: "Karim", kind: "supplier", phone: "" });
    await d.later(TRIES + 3);
    const buy = entry("purchase", 10, { money_account_id: null, person_id: karim }),
      sell = entry("sale", 1);
    await d.book.post(buy);
    await d.book.post(sell);
    await d.sync.run();
    expect(d.item(sell.id)).toMatchObject({ status: "queued", waits_for: buy.id });
    expect(inCash(d, s.cash)).toBe(5000);
    s.road = () => undefined;
    await d.later(rounds + 1);
    expect(d.outbox()).toEqual([]);
    expect(inCash(d, s.cash)).toBe(5000);
  });
  it("a sale set aside is tried again after the newer purchase that brings its goods", async () => {
    const { s, d, entry } = await lamps();
    await d.book.post(entry("purchase", 2));
    await d.sync.run();
    const sell = entry("sale", 1),
      buy = entry("purchase", 5),
      other = entry("sale", 2);
    s.road = (_fn, args) =>
      [sell.id, buy.id].includes((args.p as Args)?.id as string) ? Promise.resolve(timeout()) : undefined;
    await d.book.post(sell);
    await d.book.post(buy);
    await d.later(2 * (TRIES + 3));
    await d.book.post(other);
    await d.sync.run();
    s.road = () => undefined;
    // The sale is tried first and refused for stock. The purchase that was set aside with it brings that stock.
    await d.later(2 * (rounds + 1));
    expect(d.outbox()).toEqual([]);
    expect(inCash(d, s.cash)).toBe(-20000);
  });
  it("two changes never wait for each other", async () => {
    const { s, d, lamp } = await lamps(),
      now = () => d.book.getSnapshot()!.items.get(lamp)!;
    for (const name of ["Pan", "Pot"])
      await d.book.addItem({ id: uid(), name, unit: "pcs", sale_price: 1, income_account_id: s.income });
    await d.sync.run();
    await d.book.write("save_item", { id: lamp, name: "Pan" });
    await d.sync.run();
    const rename = d.outbox()[0]!.op_id;
    expect(d.item(rename)).toMatchObject({ status: "rejected", error: { code: "name_taken" } });
    s.road = fn => (fn === "save_item" ? Promise.resolve(timeout()) : undefined);
    await d.book.saveDetails("save_item", lamp, now(), { sale_price: 12000 });
    await d.later(TRIES + 3);
    const price = d.outbox()[1]!.op_id;
    s.road = () => undefined;
    const again = await d.book.retryChange(rename, { name: "Pot" });
    await d.sync.run();
    await d.book.retryChange(price);
    await d.later(rounds + 1);
    expect(d.outbox().map(i => i.op_id)).toEqual([again]);
    expect(d.item(again)).toMatchObject({ status: "rejected", error: { code: "name_taken" } });
    expect(now().sale_price).toBe(12000);
  });
  it("a name that is really taken is said at once, whatever else is set aside", async () => {
    const { s, d } = await lamps(),
      person = (id: string, name: string) => d.book.addPerson({ id, name, kind: "customer", phone: "" });
    const [ali, bilal, second, freed] = [uid(), uid(), uid(), uid()];
    await person(ali, "Ali");
    await d.sync.run();
    stops(s, bilal);
    await person(bilal, "Bilal");
    await d.later(TRIES + 3);
    await person(second, "Ali");
    await d.sync.run();
    expect(d.item(second)).toMatchObject({ status: "rejected", error: { code: "name_taken" } });
    await d.book.discardRejected(second);
    // Also when what is set aside is another change to the very record that has the name.
    s.road = (_fn, args) => ((args.p as Args)?.id === ali ? Promise.resolve(timeout()) : undefined);
    await d.book.saveDetails("save_person", ali, d.book.getSnapshot()!.people.get(ali)!, { phone: "0300" });
    await d.later(TRIES + 3);
    await person(second, "Ali");
    await d.sync.run();
    expect(d.item(second)).toMatchObject({ status: "rejected", error: { code: "name_taken" } });
    await d.book.discardRejected(second);
    s.road = () => undefined;
    await d.later(rounds + 1);
    // But a name that a change set aside gives up is free as soon as that change is saved.
    s.road = (_fn, args) => ((args.p as Args)?.id === ali ? Promise.resolve(timeout()) : undefined);
    await d.book.saveDetails("save_person", ali, d.book.getSnapshot()!.people.get(ali)!, {
      name: "Ali Khan",
    });
    await d.later(TRIES + 3);
    await person(freed, "Ali");
    await d.sync.run();
    expect(d.item(freed)).toMatchObject({ status: "queued" });
    s.road = () => undefined;
    await d.later(rounds + 1);
    expect(d.outbox()).toEqual([]);
  });
  it("discarding a change that is set aside leaves the next one to the same field as it was meant", async () => {
    const { s, d, lamp } = await lamps(),
      now = () => d.book.getSnapshot()!.items.get(lamp)!;
    s.road = fn => (fn === "save_item" ? Promise.resolve(timeout()) : undefined);
    await d.book.saveDetails("save_item", lamp, now(), { sale_price: 12000 });
    await d.later(TRIES + 3);
    s.road = () => undefined;
    await d.book.saveDetails("save_item", lamp, now(), { sale_price: 13000 });
    await d.book.discardRejected(d.outbox()[0]!.op_id);
    await d.sync.run();
    expect(d.outbox()).toEqual([]);
    expect(now().sale_price).toBe(13000);
  });
  it("closing and reopening the books are never tried again by themselves", async () => {
    const s = await shop(),
      d = await s.device(),
      lock = () => d.book.getSnapshot()!.organization.lock_date;
    await rpc(f.db, "close_books", s.org, "2020-03-31", uid());
    await rpc(f.db, "close_books", s.org, "2020-06-30", uid());
    await d.sync.run();
    s.road = fn => (fn === "reopen_books" ? Promise.resolve(timeout()) : undefined);
    const first = await d.book.write("reopen_books");
    await d.later(TRIES + 3);
    expect(d.item(first)).toMatchObject({ status: "rejected", error: { code: "server" } });
    s.road = () => undefined;
    await d.book.write("reopen_books");
    await d.sync.run();
    expect(lock()).toBe("2020-03-31");
    await d.later(rounds + 1);
    d.close();
    const again = await s.device(d.name);
    await again.sync.run();
    expect(again.book.getSnapshot()!.organization.lock_date).toBe("2020-03-31");
    expect(again.item(first)).toMatchObject({ status: "rejected" });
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
    // Opening the app once more, after it was set aside, is one more try.
    expect(s.sent.filter(c => op(c.args) === bad.id)).toHaveLength(TRIES + 1);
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

/** What a fresh look found (2 Jan 2027): ways in which trying again could still lose or double something. */
describe("trying again never loses a change", () => {
  const refuse = () => fails(400, { code: "P0001", hint: "mfa", message: "Verify your sign-in code" });
  /** The first try is saved but its answer is lost; every later try gets `then`. */
  const lost = (only: string, then: () => Answer): Road => {
    let tries = 0;
    return (fn, _args, real) =>
      fn !== only
        ? undefined
        : tries++
          ? Promise.resolve(then())
          : real().then(() => outages["no answer"]!());
  };
  const amount = (x: Draft, n: number): Draft => ({ ...x, input: { ...(x.input as object), amount: n } });

  it.each([10000, 13000])(
    "an edit that was saved unseen and is then changed to %i is saved as typed",
    async typed => {
      const s = await shop(),
        d = await s.device(),
        x = s.sale(10000);
      await d.book.post(x);
      await d.sync.run();
      s.road = lost("update_entry", timeout);
      await d.book.saveEdit(x.id, amount(x, 12500), contentOf(d.entry(x.id)!));
      await d.later(TRIES + 3);
      expect(d.outbox()).toMatchObject([{ status: "rejected", error: { code: "server" } }]);
      s.road = () => undefined;
      await d.book.retryRejected(d.outbox()[0]!.op_id, amount(x, typed));
      await d.later(2);
      expect(d.outbox()).toEqual([]);
      expect(await s.saved()).toEqual([{ id: x.id, amount: typed, edit_version: 3, deleted: false }]);
    },
  );

  it("an edit that was saved unseen and then changed by another device and by this one stops for review", async () => {
    const s = await shop(),
      a = await s.device(),
      b = await s.device(),
      x = s.sale(10000);
    await a.book.post(x);
    await a.sync.run();
    s.road = lost("update_entry", timeout);
    await a.book.saveEdit(x.id, amount(x, 12500), contentOf(a.entry(x.id)!));
    await a.later(TRIES + 3);
    s.road = () => undefined;
    await b.sync.run();
    await b.book.saveEdit(x.id, amount(x, 17500), contentOf(b.entry(x.id)!));
    await b.sync.run();
    await a.sync.run();
    // Back to the first amount: not the same as "left alone", so the other device's 17,500 must not win unseen.
    await a.book.retryRejected(a.outbox()[0]!.op_id, x);
    await a.later(2);
    expect(a.outbox()).toMatchObject([{ status: "rejected", error: { code: "conflict" } }]);
    expect((await s.saved())[0]!.amount).toBe(17500);
    // Having seen it, the person decides.
    await a.book.retryRejected(a.outbox()[0]!.op_id, x);
    await a.later(2);
    expect((await s.saved())[0]!.amount).toBe(10000);
  });

  it.each([
    ["nothing typed", 100, 175, undefined],
    ["another amount typed", 120, 175, "conflict"],
  ])(
    "post again after another device changed the entry, %s: its change is not overwritten",
    async (_, typed, stays, code) => {
      const s = await shop(),
        a = await s.device(),
        b = await s.device(),
        x = s.sale(100);
      s.road = lost("post_entry", refuse);
      await a.book.post(x);
      await a.later(2);
      expect(a.item(x.id)?.error?.code).toBe("mfa");
      s.road = () => undefined;
      await b.sync.run();
      await b.book.saveEdit(x.id, amount(x, 175), contentOf(b.entry(x.id)!));
      await b.sync.run();
      await a.sync.run();
      await a.book.retryRejected(x.id, amount(x, typed));
      await a.later(2);
      expect(a.outbox().map(i => i.error?.code)).toEqual(code ? [code] : []);
      expect((await s.saved()).map(e => [e.id, e.amount])).toEqual([[x.id, stays]]);
    },
  );

  it("a corrected new entry is not thrown away when its first version turns out to be saved", async () => {
    const s = await shop(),
      d = await s.device(),
      x = s.sale(100);
    s.road = fn => (fn === "post_entry" ? Promise.resolve(timeout()) : undefined);
    await d.book.post(x);
    await d.later(TRIES + 1);
    const first = d.item(x.id)!.args.p;
    await d.book.retryRejected(x.id, amount(x, 150));
    await rpc(f.db, "post_entry", s.org, first);
    await d.later(TRIES + 1);
    expect(d.item(x.id)).toMatchObject({ status: "rejected", args: { p: { input: { amount: 150 } } } });
    s.road = () => undefined;
    await d.book.retryRejected(x.id, amount(x, 150));
    await d.later(2);
    expect(d.outbox()).toEqual([]);
    expect(await s.saved()).toEqual([{ id: x.id, amount: 150, edit_version: 2, deleted: false }]);
  });

  it("after a conflict was decided, a later change by the other device is still not overwritten", async () => {
    const s = await shop(),
      a = await s.device(),
      b = await s.device(),
      x = s.sale(10000);
    await a.book.post(x);
    await a.sync.run();
    await b.sync.run();
    const opened = contentOf(a.entry(x.id)!);
    await b.book.saveEdit(x.id, amount(x, 11000), opened);
    await b.sync.run();
    await a.book.saveEdit(x.id, amount(x, 12500), opened);
    await a.sync.run();
    expect(a.outbox()[0]?.error?.code).toBe("conflict");
    s.road = fn => (fn === "update_entry" ? Promise.resolve(timeout()) : undefined);
    await a.book.retryRejected(a.outbox()[0]!.op_id, amount(x, 12500));
    await a.later(TRIES + 1);
    expect(a.outbox()[0]?.error?.code).toBe("server");
    s.road = () => undefined;
    await b.book.saveEdit(x.id, { ...amount(x, 17500), memo: "Paid by Ali" }, contentOf(b.entry(x.id)!));
    await b.sync.run();
    await a.sync.run();
    await a.book.retryRejected(a.outbox()[0]!.op_id, amount(x, 13000));
    await a.later(2);
    expect(a.outbox()[0]?.error?.code).toBe("conflict");
    expect(b.entry(x.id)).toMatchObject({ amount: 17500, memo: "Paid by Ali" });
    expect((await s.saved())[0]).toMatchObject({ amount: 17500, edit_version: 3 });
  });

  it("an edit refused at once keeps the note another device added meanwhile", async () => {
    const s = await shop(),
      a = await s.device(),
      b = await s.device(),
      x = s.sale(10000);
    await a.book.post(x);
    await a.sync.run();
    await b.sync.run();
    s.road = fn => (fn === "update_entry" ? Promise.resolve(refuse()) : undefined);
    await a.book.saveEdit(x.id, amount(x, 12500), contentOf(a.entry(x.id)!));
    await a.sync.run();
    s.road = () => undefined;
    await b.book.saveEdit(x.id, { ...x, memo: "Paid by Ali" }, contentOf(b.entry(x.id)!));
    await b.sync.run();
    await a.sync.run();
    await a.book.retryRejected(a.outbox()[0]!.op_id, amount(x, 12500));
    await a.later(2);
    expect(a.outbox()).toEqual([]);
    expect(a.entry(x.id)).toMatchObject({ amount: 12500, memo: "Paid by Ali" });
  });

  it("typing the old amount back after a refusal is a change, not something left alone", async () => {
    const s = await shop(),
      a = await s.device(),
      b = await s.device(),
      x = s.sale(10000);
    await a.book.post(x);
    await a.sync.run();
    await b.sync.run();
    s.road = fn => (fn === "update_entry" ? Promise.resolve(refuse()) : undefined);
    await a.book.saveEdit(x.id, amount(x, 12500), contentOf(a.entry(x.id)!));
    await a.sync.run();
    s.road = () => undefined;
    await b.book.saveEdit(x.id, amount(x, 17500), contentOf(b.entry(x.id)!));
    await b.sync.run();
    await a.sync.run();
    await a.book.retryRejected(a.outbox()[0]!.op_id, x);
    await a.later(2);
    expect(a.outbox()).toMatchObject([{ status: "rejected", error: { code: "conflict" } }]);
  });

  it("a field the person never touched follows the other device, also after several rounds of timeouts", async () => {
    const s = await shop(),
      a = await s.device(),
      b = await s.device(),
      x = s.sale(10000),
      broken: Road = (fn, args) =>
        fn === "update_entry" && object(args.p).id === x.id && !fixed
          ? Promise.resolve(timeout())
          : undefined;
    let fixed = false;
    await a.book.post(x);
    await a.sync.run();
    await b.sync.run();
    s.road = broken;
    const other = async (memo: string) => {
      fixed = true;
      await b.sync.run();
      const now = contentOf(b.entry(x.id)!);
      await b.book.saveEdit(x.id, { ...now, memo }, now);
      await b.sync.run();
      fixed = false;
      await a.sync.run();
    };
    await a.book.saveEdit(x.id, amount(x, 12500), contentOf(a.entry(x.id)!));
    await a.later(TRIES + 1);
    await other("x");
    await a.book.retryRejected(a.outbox()[0]!.op_id, amount(x, 13000));
    await a.later(TRIES + 1);
    expect(a.outbox()[0]).toMatchObject({ error: { code: "server" }, args: { p: { memo: "x" } } });
    await other("");
    fixed = true;
    await a.book.retryRejected(a.outbox()[0]!.op_id, { ...amount(x, 14000), memo: "x" });
    await a.later(2);
    expect(a.outbox()).toEqual([]);
    expect(a.entry(x.id)).toMatchObject({ amount: 14000, memo: "" });
  });

  it("putting the clock of the device back does not hold the queue", async () => {
    const s = await shop(),
      d = await s.device(),
      sales = [s.sale(100), s.sale(200)];
    for (const x of sales) await d.book.post(x);
    s.road = fn => (fn === "post_entry" ? Promise.resolve(timeout()) : undefined);
    await d.sync.run();
    s.road = () => undefined;
    s.clock -= 86_400_000;
    await d.sync.run();
    expect(d.outbox()).toEqual([]);
    expect(await s.saved()).toHaveLength(2);
  });

  it("quick taps on try now do not use up the tries", async () => {
    const s = await shop(),
      d = await s.device(),
      x = s.sale(100);
    s.road = fn => (fn === "post_entry" ? Promise.resolve(timeout()) : undefined);
    await d.book.post(x);
    await d.sync.run();
    for (let tap = 0; tap < 10; tap++) await d.sync.retryNow();
    expect(d.item(x.id)).toMatchObject({ status: "queued", failures: 1 });
  });

  it("reopening the books again after an ordinary refusal reopens one closing, not two", async () => {
    const s = await shop(),
      d = await s.device();
    await rpc(f.db, "close_books", s.org, "2020-03-31", uid());
    await rpc(f.db, "close_books", s.org, "2020-06-30", uid());
    s.road = lost("reopen_books", refuse);
    const reopen = await d.book.write("reopen_books");
    await d.later(3);
    expect(d.item(reopen)?.error?.code).toBe("mfa");
    s.road = () => undefined;
    await d.book.retryChange(reopen);
    await d.sync.run();
    expect(d.outbox()).toEqual([]);
    expect(d.book.getSnapshot()!.organization.lock_date).toBe("2020-03-31");
  });

  it("an entry sent by the previous version of the app, without the new notes, is not posted twice", async () => {
    const s = await shop(),
      d = await s.device(),
      x = s.sale(100);
    s.road = lost("post_entry", refuse);
    await d.book.post(x);
    await d.sync.run();
    await d.store.update(state => {
      for (const i of state.outbox) delete i.unsure;
    });
    await d.later(2);
    expect(d.item(x.id)?.error?.code).toBe("mfa");
    s.road = () => undefined;
    await d.book.retryRejected(x.id, x);
    await d.later(2);
    expect(d.outbox()).toEqual([]);
    expect((await s.saved()).map(e => e.id)).toEqual([x.id]);
  });

  it.each<[string, () => Answer]>([
    ["an empty answer", () => ({ data: null, error: null, status: 204 })],
    ["a Wi-Fi sign-in page", () => fails(200, { message: "<html>Sign in</html>" })],
    ["a request timeout on the way", () => fails(408, { message: "Request Timeout" })],
  ])("%s is a lost connection, not a saved or a refused entry", async (_, odd) => {
    const s = await shop(),
      d = await s.device(),
      x = s.sale(100);
    s.road = fn => (fn === "post_entry" ? Promise.resolve(odd()) : undefined);
    await d.book.post(x);
    await d.later(TRIES * 2);
    expect(d.outbox()).toMatchObject([{ op_id: x.id, status: "queued" }]);
    s.road = () => undefined;
    await d.later(1);
    expect(d.outbox()).toEqual([]);
    expect((await s.saved()).map(e => e.id)).toEqual([x.id]);
  });

  it("a refusal that did not come from the books keeps the id, because they may have saved it", async () => {
    const s = await shop(),
      d = await s.device(),
      x = s.sale(100);
    s.road = (fn, _args, real) =>
      fn === "post_entry" ? real().then(() => fails(403, { message: "Blocked" })) : undefined;
    await d.book.post(x);
    await d.sync.run();
    expect(d.item(x.id)).toMatchObject({ status: "rejected", error: { code: "request" } });
    s.road = () => undefined;
    await d.book.retryRejected(x.id, x);
    await d.later(1);
    expect((await s.saved()).map(e => e.id)).toEqual([x.id]);
  });

  it("the first answer, given again later, does not put an old phone number over a newer one", async () => {
    const s = await shop(),
      a = await s.device(),
      b = await s.device(),
      ali = uid(),
      phone = (d: typeof a) => d.book.getSnapshot()!.people.get(ali)?.phone;
    await a.book.addPerson({ id: ali, name: "Ali", kind: "customer", phone: "1" });
    await a.sync.run();
    await b.sync.run();
    const change = (d: typeof a, to: string) => {
      const row = d.book.getSnapshot()!.people.get(ali)!;
      return d.book.write("save_person", {
        id: ali,
        name: "Ali",
        kind: "customer",
        phone: to,
        version: row.version,
      });
    };
    s.road = lost("save_person", timeout);
    await change(a, "2");
    await a.sync.run();
    s.road = () => undefined;
    await b.sync.run();
    await change(b, "3");
    await b.sync.run();
    await a.later(2);
    expect(a.outbox()).toEqual([]);
    expect(phone(a)).toBe("3");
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

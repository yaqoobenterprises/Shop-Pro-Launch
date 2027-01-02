// Release 1 (27 Dec 2026): nothing a person enters may disappear, be overwritten or look saved when it is not.
import "fake-indexeddb/auto";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import type { Session } from "@supabase/supabase-js";
import { fixture, rpc, uid, type Fixture } from "./fixture";
import { signIn } from "./setup";
import { engineRows } from "./engine-fixture";
import { BookStore, contentOf } from "../src/data/book-store";
import { openLocalStore } from "../src/data/store";
import { Sync } from "../src/data/sync";
import { Atom } from "../src/data/observable";
import { DataRuntime } from "../src/data/runtime";
import type { Auth } from "../src/data/auth";
import type { ServerEntry, Transport } from "../src/data/types";
import { peopleSummary } from "../src/engine/daily-reports";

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

/** One shop on the real SQL, opened on two devices. */
async function shop() {
  // One person can have up to 5 businesses.
  await signIn(f.db, uid());
  const org = await rpc<string>(f.db, "create_organization", `Safety ${uid()}`, "Owner"),
    rows = await engineRows({ ...f, org });
  const cash = rows.accounts.find(a => a.role === "cash")!.id,
    income = rows.accounts.find(a => a.code === 4010)!.id;
  const transport: Transport = {
    async rpc<T>(fn: string, args: Record<string, unknown>) {
      return rpc<T>(f.db, fn, ...Object.values(args));
    },
    async entry(o, id) {
      return (
        (
          await f.db.query<{ row: ServerEntry }>(
            `select to_jsonb(e)||jsonb_build_object('lines',coalesce((select jsonb_agg(to_jsonb(l) order by id) from public.entry_lines l where l.entry_id=e.id),'[]')) row from public.entries e where org_id=$1 and id=$2`,
            [o, id],
          )
        ).rows[0]?.row ?? null
      );
    },
  };
  async function device() {
    let online = true;
    const store = await openLocalStore(f.userA, org, `safety-${uid()}`),
      sync = new Sync(store, transport, { online: () => online });
    const book = new BookStore(
      store,
      () => {},
      () => online,
    );
    cleanup.push(() => {
      sync.stop();
      book.dispose();
      store.close();
    });
    await sync.run();
    const sale = (amount: number, extra: Record<string, unknown> = {}, id = uid()) => ({
      id,
      kind: "sale" as const,
      date: "2020-06-15",
      memo: "",
      input: { amount, income_account_id: income, money_account_id: cash, ...extra },
    });
    return {
      store,
      sync,
      book,
      sale,
      offline: () => {
        online = false;
      },
      online: () => {
        online = true;
      },
      owes: (person: string) =>
        peopleSummary(book.getSnapshot()!, book.getSnapshot()!.today).rows.find(r => r.person.id === person)!
          .balance,
      entry: (id: string) => book.getSnapshot()!.entries.get(id)!,
      refused: () => store.getSnapshot().outbox.filter(i => i.status === "rejected"),
    };
  }
  return { org, rows, cash, income, transport, device };
}

it("one refused entry does not hide or hold back the same customer's later entries", async () => {
  const s = await shop(),
    sugar = uid(),
    ali = uid();
  await rpc(f.db, "save_item", s.org, {
    id: sugar,
    name: "Sugar",
    sale_price: 20000,
    income_account_id: s.income,
  });
  await rpc(f.db, "save_person", s.org, { id: ali, name: "Ali", kind: "customer" });
  await rpc(f.db, "post_entry", s.org, {
    id: uid(),
    kind: "opening",
    date: "2020-06-01",
    input: { item_id: sugar, qty: 1, unit_cost: 15000 },
  });
  const a = await s.device(),
    b = await s.device();
  a.offline();
  b.offline();
  const lastKilo = (person: string | null) => ({
    items: [{ item_id: sugar, qtyMilli: 1000, unit_price: 20000 }],
    person_id: person,
    money_account_id: person ? null : s.cash,
    amount: undefined,
    income_account_id: undefined,
  });
  const clean = (input: object) => JSON.parse(JSON.stringify(input)) as object;
  await a.book.post({ id: uid(), kind: "sale", date: "2020-06-15", memo: "", input: clean(lastKilo(null)) });
  const refused = uid(),
    good = uid();
  await b.book.post({ id: refused, kind: "sale", date: "2020-06-15", memo: "", input: clean(lastKilo(ali)) });
  await b.book.post(b.sale(30000, { person_id: ali, money_account_id: null }, good));
  a.online();
  await a.sync.run();
  b.online();
  await b.sync.run();
  expect(b.refused().map(i => i.op_id)).toEqual([refused]);
  expect(b.entry(good)).toMatchObject({ pending: false, amount: 30000 });
  expect(b.owes(ali)).toBe(30000);
  const next = uid();
  await b.book.post(b.sale(5000, { person_id: ali, money_account_id: null }, next));
  await b.sync.run();
  expect(b.entry(next).no).toBeGreaterThan(0);
  expect(b.owes(ali)).toBe(35000);
});

it("a refused archive leaves the customer's other work alone and can be sent again", async () => {
  const s = await shop(),
    ali = uid(),
    a = await s.device();
  await rpc(f.db, "save_person", s.org, { id: ali, name: "Ali", kind: "customer" });
  await a.sync.run();
  await a.book.post(a.sale(90000, { person_id: ali, money_account_id: null }));
  await a.sync.run();
  await a.book.write("save_person", { id: ali, archived: true });
  await a.sync.run();
  const op = a.refused()[0]!;
  expect(op.error).toMatchObject({ code: "has_balance" });
  await a.book.post({
    id: uid(),
    kind: "receive",
    date: "2020-06-16",
    memo: "",
    input: { amount: 90000, money_account_id: s.cash, person_id: ali },
  });
  await a.sync.run();
  expect(a.owes(ali)).toBe(0);
  await a.book.retryChange(op.op_id);
  await a.sync.run();
  expect(a.store.getSnapshot().outbox).toEqual([]);
  expect(a.book.getSnapshot()!.people.get(ali)?.archived_at).toBeTruthy();
});

it("the same new customer on two offline devices: the second one's sale moves to the first, its opening balance waits", async () => {
  const s = await shop(),
    a = await s.device(),
    b = await s.device(),
    first = uid(),
    second = uid(),
    sale = uid(),
    opening = uid();
  const receivable = s.rows.accounts.find(x => x.role === "receivable")!.id;
  a.offline();
  b.offline();
  await a.book.addPerson({ id: first, name: "Ahmed", kind: "customer", phone: "" });
  await b.book.addPerson(
    { id: second, name: "Ahmed", kind: "customer", phone: "" },
    {
      id: opening,
      kind: "opening",
      date: "2020-06-01",
      memo: "Opening balance",
      input: { account_id: receivable, person_id: second, amount: 20000, side: "dr" },
    },
  );
  await b.book.post(b.sale(90000, { person_id: second, money_account_id: null }, sale));
  a.online();
  await a.sync.run();
  b.online();
  await b.sync.run();
  const op = b.refused()[0]!;
  expect(op.error).toMatchObject({ code: "name_taken" });
  await b.book.useExisting(op.op_id, first);
  await b.sync.run();
  expect(b.entry(sale)).toMatchObject({ pending: false, person_ids: [first] });
  expect(b.owes(first)).toBe(90000);
  expect(b.refused().map(i => [i.op_id, i.error?.code])).toEqual([[opening, "opening_exists"]]);
  await b.book.discardRejected(opening);
  expect(b.store.getSnapshot().outbox).toEqual([]);
});

it("a new customer refused for its name goes through under another name, with everything that waited for it", async () => {
  const s = await shop(),
    a = await s.device(),
    b = await s.device(),
    second = uid(),
    sale = uid();
  a.offline();
  b.offline();
  await a.book.addPerson({ id: uid(), name: "Ahmed", kind: "customer", phone: "" });
  await b.book.addPerson({ id: second, name: "Ahmed", kind: "customer", phone: "" });
  await b.book.post(b.sale(90000, { person_id: second, money_account_id: null }, sale));
  a.online();
  await a.sync.run();
  b.online();
  await b.sync.run();
  await b.book.retryChange(b.refused()[0]!.op_id, { name: "Ahmed Butcher" });
  await b.sync.run();
  expect(b.store.getSnapshot().outbox).toEqual([]);
  expect(b.owes(second)).toBe(90000);
});

it("a note saved from a form that was open too long keeps the newer amount", async () => {
  const s = await shop(),
    a = await s.device(),
    id = uid();
  await a.book.post(a.sale(10000, {}, id));
  await a.sync.run();
  const b = await s.device(),
    opened = contentOf(a.entry(id));
  await b.book.saveEdit(id, b.sale(15000, {}, id), contentOf(b.entry(id)));
  await b.sync.run();
  await a.sync.run();
  expect(a.entry(id).amount).toBe(15000);
  await expect(
    a.book.saveEdit(id, { ...a.sale(10000, {}, id), memo: "Paid by Bilal" }, opened),
  ).resolves.toBe("merged");
  await a.sync.run();
  expect(a.entry(id)).toMatchObject({ amount: 15000, memo: "Paid by Bilal", pending: false });
});

it("two different amounts are never settled by the last save: the second one waits for review", async () => {
  const s = await shop(),
    a = await s.device(),
    id = uid();
  await a.book.post(a.sale(10000, {}, id));
  await a.sync.run();
  const b = await s.device(),
    opened = contentOf(a.entry(id));
  await b.book.saveEdit(id, b.sale(15000, {}, id), contentOf(b.entry(id)));
  await b.sync.run();
  await a.sync.run();
  await expect(a.book.saveEdit(id, a.sale(12000, {}, id), opened)).resolves.toBe("conflict");
  await a.sync.run();
  expect(a.entry(id)).toMatchObject({ amount: 15000, pending: false });
  expect(a.refused()[0]).toMatchObject({
    error: { code: "conflict" },
    args: { p: { input: { amount: 12000 } } },
  });
  await expect(a.book.remove(id, opened)).rejects.toMatchObject({ code: "conflict" });
  await expect(a.book.remove(id)).rejects.toMatchObject({ code: "review" });
});

it("offline edits land on top of another device's change, one after the other", async () => {
  const s = await shop(),
    a = await s.device(),
    id = uid();
  await a.book.post(a.sale(10000, {}, id));
  await a.sync.run();
  const b = await s.device();
  a.offline();
  await a.book.saveEdit(id, { ...a.sale(10000, {}, id), memo: "Paid" }, contentOf(a.entry(id)));
  await a.book.saveEdit(id, { ...a.sale(10000, {}, id), memo: "Paid by Bilal" }, contentOf(a.entry(id)));
  await b.book.saveEdit(id, b.sale(15000, {}, id), contentOf(b.entry(id)));
  await b.sync.run();
  a.online();
  await a.sync.run();
  expect(a.store.getSnapshot().outbox).toEqual([]);
  expect(a.entry(id)).toMatchObject({ amount: 15000, memo: "Paid by Bilal", pending: false });
});

it("an offline amount that differs from another device's amount is refused on this device, not sent over it", async () => {
  const s = await shop(),
    a = await s.device(),
    id = uid();
  await a.book.post(a.sale(10000, {}, id));
  await a.sync.run();
  const b = await s.device();
  a.offline();
  await a.book.saveEdit(id, a.sale(12000, {}, id), contentOf(a.entry(id)));
  await b.book.saveEdit(id, { ...b.sale(15000, {}, id), memo: "Corrected" }, contentOf(b.entry(id)));
  await b.sync.run();
  a.online();
  await a.sync.run();
  expect(a.entry(id)).toMatchObject({ amount: 15000, memo: "Corrected" });
  // The kept edit holds only what this person changed; the other device's note is not undone by it.
  expect(a.refused()[0]).toMatchObject({
    error: { code: "conflict" },
    args: { p: { memo: "Corrected", input: { amount: 12000 } } },
  });
});

it("says synced only when the server has answered and nothing waits", async () => {
  const s = await shop(),
    store = await openLocalStore(f.userA, s.org, `safety-${uid()}`),
    sync = new Sync(store, s.transport, { online: () => true }),
    book = new BookStore(
      store,
      () => {},
      () => true,
    );
  cleanup.push(() => {
    sync.stop();
    book.dispose();
    store.close();
  });
  expect(sync.status.getSnapshot()).toEqual({ state: "waiting", pending: 0, rejected: 0 });
  await sync.run();
  expect(sync.status.getSnapshot().state).toBe("synced");
  await book.post({
    id: uid(),
    kind: "owner_in",
    date: "2020-06-15",
    input: { amount: 100, money_account_id: s.cash },
  });
  expect(sync.status.getSnapshot()).toEqual({ state: "waiting", pending: 1, rejected: 0 });
  await sync.retryNow();
  expect(sync.status.getSnapshot()).toEqual({ state: "synced", pending: 0, rejected: 0 });
});

it("a failed list of businesses at start does not stop the open books from syncing, and is asked for again", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  vi.stubGlobal("requestAnimationFrame", undefined);
  vi.stubGlobal("navigator", { onLine: true });
  const s = await shop(),
    saved = await openLocalStore(f.userA, s.org);
  const seed = new Sync(saved, s.transport, { online: () => true });
  await seed.run();
  seed.stop();
  const id = uid(),
    offline = new BookStore(
      saved,
      () => {},
      () => false,
    );
  await offline.post({
    id,
    kind: "owner_in",
    date: "2020-06-15",
    input: { amount: 100, money_account_id: s.cash },
  });
  offline.dispose();
  saved.close();
  let lists = 0;
  const from = () => ({
    select: () => ({
      eq: () => ({
        eq: async () => {
          lists++;
          return lists < 3
            ? { data: null, error: { message: "Service unavailable", status: 503 } }
            : { data: [{ organizations: s.rows.organization }], error: null };
        },
      }),
    }),
  });
  const client = {
    from,
    rpc: (fn: string, args: Record<string, unknown>) => {
      const r = s.transport.rpc(fn, args).then(data => ({ data, error: null }));
      return Object.assign(r, { abortSignal: () => r });
    },
  };
  const auth = {
    session$: new Atom<Session | null>({ user: { id: f.userA } } as Session),
    ready: Promise.resolve(),
    refresh: async () => true,
    state$: new Atom({ starting: false, mfa: false, ended: false, offline: false }),
    client,
  } as unknown as Auth;
  const runtime = new DataRuntime(auth, { getItem: () => s.org, setItem() {} });
  try {
    await vi.waitFor(async () => {
      await vi.advanceTimersByTimeAsync(50);
      expect(runtime.workspace$.getSnapshot().sync?.status.getSnapshot()).toEqual({
        state: "synced",
        pending: 0,
        rejected: 0,
      });
    });
    expect(runtime.workspace$.getSnapshot().book!.getSnapshot()!.entries.get(id)?.no).toBeGreaterThan(0);
    await vi.waitFor(async () => {
      await vi.advanceTimersByTimeAsync(3000);
      expect(lists).toBeGreaterThanOrEqual(3);
    });
  } finally {
    runtime.dispose();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it("a message can wait for the real answer: done, refused or still waiting", async () => {
  const s = await shop(),
    a = await s.device(),
    ali = uid(),
    money = () => ({ money_account_id: s.cash });
  await a.book.addPerson({ id: ali, name: "Ali", kind: "customer", phone: "" });
  await a.sync.run();
  const archive = await a.book.write("save_person", { id: ali, archived: true }),
    asked = a.book.outcome(archive);
  await a.sync.run();
  expect(await asked).toBe("done");
  const back = await a.book.write("save_person", { id: ali, archived: false });
  await a.sync.run();
  expect(await a.book.outcome(back)).toBe("done");
  await a.book.post({
    id: uid(),
    kind: "receive",
    date: "2020-06-15",
    memo: "",
    input: { ...money(), person_id: ali, amount: 500 },
  });
  await a.sync.run();
  const refused = await a.book.write("save_person", { id: ali, archived: true });
  await a.sync.run();
  expect(await a.book.outcome(refused)).toBe("refused");
  expect(a.refused()[0]!.error!.message).toMatch(/balance/i);
  a.offline();
  const later = await a.book.write("save_person", { id: uid(), name: "Bilal", kind: "customer" });
  expect(await a.book.outcome(later)).toBe("waiting");
  a.online();
  expect(await a.book.outcome(later, 20)).toBe("waiting");
});

// Release 2: a customer or an item form that was open for a while.
it("two devices change different fields of one item: both changes stay", async () => {
  const s = await shop(),
    rice = uid();
  await rpc(f.db, "save_item", s.org, {
    id: rice,
    name: "Rice",
    unit: "kg",
    sale_price: 20000,
    income_account_id: s.income,
  });
  const a = await s.device(),
    b = await s.device(),
    of = (d: typeof a) => d.book.getSnapshot()!.items.get(rice)!,
    form = (i: ReturnType<typeof of>, change: object) => ({
      name: i.name,
      unit: i.unit,
      sale_price: i.sale_price,
      note: i.note,
      ...change,
    });
  const openedA = of(a),
    openedB = of(b);
  expect(
    await a.book.saveDetails("save_item", rice, openedA, form(openedA, { sale_price: 25000 })),
  ).toBeNull();
  await a.sync.run();
  // B has not heard of it yet, and only its note was typed, so only the note is sent.
  expect(await b.book.saveDetails("save_item", rice, openedB, form(openedB, { note: "Basmati" }))).toBeNull();
  expect(b.store.getSnapshot().outbox[0]!.args.p).toMatchObject({ note: "Basmati" });
  expect(b.store.getSnapshot().outbox[0]!.args.p).not.toHaveProperty("sale_price");
  await b.sync.run();
  await a.sync.run();
  for (const d of [a, b]) expect(of(d)).toMatchObject({ sale_price: 25000, note: "Basmati" });
  expect(b.refused()).toEqual([]);
  // Nothing changed: nothing is sent.
  expect(await a.book.saveDetails("save_item", rice, of(a), form(of(a), {}))).toBeNull();
  expect(a.store.getSnapshot().outbox).toEqual([]);
});

it("two devices change the same field: the second stops for review, then either value can win", async () => {
  const s = await shop(),
    rice = uid();
  await rpc(f.db, "save_item", s.org, {
    id: rice,
    name: "Rice",
    unit: "kg",
    sale_price: 20000,
    income_account_id: s.income,
  });
  const a = await s.device(),
    b = await s.device(),
    price = (d: typeof a) => d.book.getSnapshot()!.items.get(rice)!.sale_price;
  const opened = b.book.getSnapshot()!.items.get(rice)!;
  b.offline();
  await b.book.saveDetails("save_item", rice, opened, { sale_price: 30000 });
  await a.book.saveDetails("save_item", rice, a.book.getSnapshot()!.items.get(rice)!, { sale_price: 25000 });
  await a.sync.run();
  b.online();
  await b.sync.run();
  expect(b.refused()).toMatchObject([
    {
      error: { code: "conflict", message: "Rice was changed on another device" },
      was: { sale_price: 20000 },
    },
  ]);
  expect(price(b)).toBe(25000);
  await b.book.retryChange(b.refused()[0]!.op_id);
  await b.sync.run();
  await a.sync.run();
  expect([price(a), price(b), b.store.getSnapshot().outbox.length]).toEqual([30000, 30000, 0]);
  // The form was still open while the newer price arrived: the clash shows at once, before anything is sent.
  const late = await b.book.saveDetails("save_item", rice, opened, { sale_price: 31000 });
  expect(b.refused().map(i => i.op_id)).toEqual([late]);
  await b.book.discardRejected(late!);
  expect(price(b)).toBe(30000);
});

it("several offline changes to one customer go out in order, also right after adding them", async () => {
  const s = await shop(),
    ali = uid(),
    a = await s.device();
  const of = () => a.book.getSnapshot()!.people.get(ali)!;
  a.offline();
  await a.book.addPerson({ id: ali, name: "Ali", kind: "customer", phone: "" });
  await a.book.saveDetails("save_person", ali, of(), { name: "Ali", phone: "0300", note: "" });
  await a.book.saveDetails("save_person", ali, of(), { name: "Ali Khan", phone: "0300", note: "" });
  await a.book.saveDetails("save_person", ali, of(), { name: "Ali Khan", phone: "0301", note: "" });
  a.online();
  await a.sync.run();
  expect(a.store.getSnapshot().outbox).toEqual([]);
  expect(of()).toMatchObject({ name: "Ali Khan", phone: "0301", kind: "customer" });
});

it("a change that crosses another on the way to the server is put on top of it, not refused", async () => {
  const s = await shop(),
    rice = uid();
  await rpc(f.db, "save_item", s.org, {
    id: rice,
    name: "Rice",
    unit: "kg",
    sale_price: 20000,
    income_account_id: s.income,
  });
  const a = await s.device(),
    opened = a.book.getSnapshot()!.items.get(rice)!,
    send = s.transport.rpc;
  let crossed = false;
  s.transport.rpc = async function <T>(fn: string, args: Record<string, unknown>) {
    if (fn === "save_item" && !crossed) {
      crossed = true;
      await rpc(f.db, "save_item", s.org, { id: rice, note: "From the other counter" });
    }
    return send<T>(fn, args);
  };
  await a.book.saveDetails("save_item", rice, opened, { sale_price: 22000 });
  await a.sync.run();
  expect(a.refused()).toEqual([]);
  expect(a.book.getSnapshot()!.items.get(rice)).toMatchObject({
    sale_price: 22000,
    note: "From the other counter",
  });
  // An old version is refused by the database itself.
  await expect(rpc(f.db, "save_item", s.org, { id: rice, sale_price: 1, version: 1 })).rejects.toMatchObject({
    hint: "conflict",
    message: "Rice was changed on another device",
  });
});

it("two offline devices enter the same opening stock: the second one waits for review", async () => {
  const s = await shop(),
    rice = uid();
  await rpc(f.db, "save_item", s.org, {
    id: rice,
    name: "Rice",
    unit: "kg",
    sale_price: 20000,
    income_account_id: s.income,
  });
  const a = await s.device(),
    b = await s.device(),
    opening = () => ({
      id: uid(),
      kind: "opening" as const,
      date: "2020-06-01",
      memo: "Opening stock",
      input: { item_id: rice, qtyMilli: 10000, unit_cost: 60000 },
    });
  a.offline();
  b.offline();
  await a.book.post(opening());
  await b.book.post(opening());
  a.online();
  await a.sync.run();
  b.online();
  await b.sync.run();
  expect(b.refused()).toMatchObject([{ error: { code: "opening" } }]);
  expect(b.refused()[0]!.error!.message).toMatch(
    /^Rice already has opening stock, in entry #\d+\. Use Adjust stock to change the count$/,
  );
  expect(b.book.getSnapshot()!.stock(rice)).toMatchObject({ qtyMilli: 10000, value: 600000 });
});

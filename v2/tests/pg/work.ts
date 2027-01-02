// The oracle for 20270102090000_fast_books.sql: the same made-up work goes into two copies of one database, one with the
// functions before that migration and one with it, and everything that comes out must be equal. Work that differs stops
// with the seed, so the same run can be made again: ORACLE_SEED=<seed> npm run test:pg -- oracle.pg
import { readFileSync } from "node:fs";
import { join } from "node:path";

export interface Db {
  query(sql: string, args?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
  exec(sql: string): Promise<unknown>;
}
export const BEFORE = "20261228090000_refund_stock_rules.sql";
export const MIGRATION = "20270102090000_fast_books.sql";
const at = (...path: string[]) => readFileSync(join(import.meta.dirname, "..", "..", ...path), "utf8");
export const migration = () => at("supabase", "migrations", MIGRATION);
export const undo = () => at("supabase", "undo", MIGRATION);
export const audit = () => at("scripts", "audit_v2_readonly.sql");

type Row = Record<string, unknown>;
type Work = { id: string; kind: string; version: number; date: string; input: Row & { items?: Row[] } };

/** Repeatable random numbers: the same seed makes the same work. */
function dice(seed: number) {
  let state = (seed * 7919 + 17) % 2147483647;
  const roll = () => (state = (state * 48271) % 2147483647) / 2147483647;
  const int = (lo: number, hi: number) => lo + Math.floor(roll() * (hi - lo + 1));
  return {
    roll,
    int,
    pick: <T>(list: readonly T[]): T => list[int(0, list.length - 1)]!,
    maybe: (p: number) => roll() < p,
    uuid: () => {
      const hex = Array.from({ length: 32 }, () => int(0, 15).toString(16)).join("");
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20)}`;
    },
  };
}

const clock = new Set(["created_at", "updated_at", "deleted_at", "at"]);
/** The server makes up the id of a closing entry, so it differs between the copies: here it goes by its number. */
const closings = new Map<string, string>();
/** Times differ between the copies; whether there is one must not. */
const clean = (v: unknown) =>
  JSON.stringify(v, (k, x: unknown) => {
    if (clock.has(k)) return Boolean(x);
    if (k === "lines" && Array.isArray(x)) return inOrder(x as Row[]);
    return closings.get(x as string) ?? x;
  });
/** close_books writes one line per account in whatever order the server finds them, before and now. Nobody sees it, so
 *  these lines are compared by account, without the line's own number. */
const inOrder = (lines: Row[]) =>
  lines.some(l => closings.has(l.entry_id as string))
    ? lines
        .map(({ id: _, ...line }) => line)
        .sort((a, b) => String(a.account_id).localeCompare(String(b.account_id)))
    : lines;
async function call(db: Db, fn: string, args: unknown[]): Promise<string> {
  const values = args.map(x => (x && typeof x === "object" ? JSON.stringify(x) : x));
  try {
    const r = await db.query(`select public.${fn}(${args.map((_, i) => `$${i + 1}`).join(",")}) r`, values);
    const answer = r.rows[0]!.r as { id?: string; no?: number; kind?: string } | null;
    if (answer?.kind === "close") closings.set(answer.id!, `closing ${answer.no}`);
    return clean(answer);
  } catch (e) {
    const { code, hint, message } = e as { code?: string; hint?: string; message?: string };
    return ["ERR", code, hint, message].join(" ");
  }
}
export async function signedIn(db: Db, user: string) {
  await db.query(
    "select set_config('request.jwt.claim.sub',$1,false), set_config('request.jwt.claims',$2,false)",
    [user, JSON.stringify({ sub: user, aal: "aal1" })],
  );
}

export interface Run {
  seed: number;
  /** Steps before the migration, and after it. */
  before: number;
  after: number;
  /** After how many lines the new functions note a position: small, so that short work uses many. */
  noteAfter: number;
  /** A database with the migrations up to BEFORE. */
  first: () => Promise<Db>;
  /** An exact copy of it, with everything in it. */
  copy: (db: Db) => Promise<Db>;
}
/** One run. Gives how much work was saved and refused, or throws at the first difference. */
export async function compare(run: Run) {
  const d = dice(run.seed),
    old = await run.first(),
    user = d.uuid();
  await signedIn(old, user);
  const org = JSON.parse(await call(old, "create_organization", ["Oracle", "Owner"])) as string;
  const accounts = (await old.query("select id, code, role from public.accounts where org_id=$1", [org]))
    .rows;
  const role = (r: string) => accounts.find(a => a.role === r)!.id as string,
    code = (c: number) => accounts.find(a => Number(a.code) === c)!.id as string,
    cash = role("cash");
  const items = [0, 1, 2].map(() => d.uuid()),
    people = { customer: [0, 1, 2], supplier: [0, 1], lender: [0] },
    who = {} as Record<keyof typeof people, string[]>;
  const must = async (fn: string, p: Row) => {
    const answer = await call(old, fn, [org, p]);
    if (answer.startsWith("ERR")) throw new Error(`The oracle could not start: ${answer}`);
  };
  for (const [i, id] of items.entries())
    await must("save_item", { id, name: `Item ${i}`, income_account_id: code(4010) });
  for (const [kind, list] of Object.entries(people) as [keyof typeof people, number[]][]) {
    who[kind] = list.map(() => d.uuid());
    for (const [i, id] of who[kind].entries()) await must("save_person", { id, name: `${kind} ${i}`, kind });
  }

  const day = () => `2023-0${d.int(1, 6)}-${String(d.int(1, 28)).padStart(2, "0")}`,
    qty = () => d.pick([1, 2, 3, 0.5, 1.25, 0.333, 7]),
    price = () => d.pick([100, 133, 150, 199, 1001, 7, 0]),
    amount = () => d.pick([100, 500, 2500, 99999]),
    party = (list: string[]) =>
      d.maybe(0.5)
        ? { person_id: null, money_account_id: cash }
        : { person_id: d.pick(list), money_account_id: null },
    rows = (buying: boolean, key: string) =>
      Array.from({ length: d.pick([1, 1, 1, 2, 3]) }, () => ({
        item_id: d.pick(items),
        qty: buying ? d.pick([5, 20, 50, 3.5]) : qty(),
        [key]: price(),
      }));
  const all: Work[] = [],
    money = (person: string) => ({ amount: amount(), person_id: person, money_account_id: cash });
  const make: Record<string, () => Row> = {
    sale: () => ({ items: rows(false, "unit_price"), ...party(who.customer) }),
    purchase: () => ({
      items: rows(true, "unit_cost").map(r => (d.maybe(0.3) ? { ...r, amount: d.int(1, 9999) } : r)),
      ...party(who.supplier),
    }),
    purchase_return: () => ({ items: rows(false, "unit_cost").slice(0, 1), ...party(who.supplier) }),
    sale_return: () => {
      const sales = all.filter(e => e.kind === "sale");
      if (!sales.length || d.maybe(0.4))
        return { items: rows(false, "unit_price").slice(0, 2), ...party(who.customer) };
      const s = d.pick(sales.slice(-40)),
        person = s.input.person_id;
      return {
        // The same id can be written in more than one way.
        sale_id: d.maybe(0.1) ? s.id.toUpperCase() : d.maybe(0.03) ? "nothing" : s.id,
        items: s.input
          .items!.slice(0, d.pick([1, 3]))
          .map(r => ({ ...r, qty: d.maybe(0.6) ? r.qty : qty() })),
        person_id: person,
        money_account_id: person ? null : cash,
      };
    },
    stock_adjust: () => ({
      item_id: d.pick(items),
      qty: d.pick([-1, -2.5, 3, 10]),
      ...(d.maybe(0.3) ? { unit_cost: d.int(50, 300) } : {}),
    }),
    receive: () => money(d.pick(who.customer)),
    pay: () => money(d.pick(who.supplier)),
    loan_in: () => money(who.lender[0]!),
    loan_out: () => money(who.lender[0]!),
    expense: () => ({ amount: amount(), expense_account_id: code(5020), ...party(who.supplier) }),
    opening: () =>
      d.maybe(0.5)
        ? { item_id: d.pick(items), qty: d.int(1, 9), unit_cost: d.int(50, 300) }
        : { amount: amount(), account_id: role("receivable"), person_id: d.pick(who.customer) },
    journal: () => {
      const v = d.int(1, 3000),
        [debit, credit] = d.maybe(0.5) ? [v, 0] : [0, v];
      return {
        lines: [
          {
            account_id: role(d.pick(["receivable", "customer_advance"])),
            person_id: d.pick(who.customer),
            debit,
            credit,
          },
          { account_id: cash, debit: credit, credit: debit },
        ],
      };
    },
  };
  const often =
    "sale sale sale sale sale purchase purchase sale_return sale_return sale_return purchase_return stock_adjust receive receive pay journal loan_in loan_out expense opening";
  const draft = (kind: string) => ({
    kind,
    date: day(),
    memo: d.maybe(0.1) ? "note" : "",
    input: make[kind]!() as Work["input"],
  });

  let fast: Db | undefined,
    step = 0;
  const stop = (what: string) => {
    throw new Error(`ORACLE seed ${run.seed}, step ${step}: ${what}`);
  };
  const both = async (fn: string, args: unknown[]) => {
    const [a, b] = await Promise.all([call(old, fn, args), fast ? call(fast, fn, args) : undefined]);
    if (b !== undefined && a !== b)
      stop(
        `${fn} ${JSON.stringify(args).slice(0, 600)}\n  before ${a.slice(0, 800)}\n  now    ${b.slice(0, 800)}`,
      );
    return a;
  };
  const reports = [
    "select l.*, case when e.kind = 'close' then null else l.id end id from public.entry_lines l join public.entries e on e.id = l.entry_id order by e.kind = 'close', case when e.kind = 'close' then l.entry_no else l.id end, l.account_id",
    "select to_jsonb(e) r from public.entries e order by no",
    "select seq, table_name, row_id, version from public.sync_changes order by seq",
    "select to_jsonb(h) - 'tx' r from public.entry_history h order by id",
    ...["2023-03-15", "2023-06-30"].flatMap(to => [
      `select * from public.account_balances('${org}', '${to}')`,
      `select * from public.person_balances('${org}', '${to}')`,
      `select * from public.stock_on_hand('${org}', '${to}')`,
      `select * from public.profit_and_loss('${org}', '2023-01-01', '${to}')`,
      `select * from public.ageing('${org}', 'receivable', '${to}')`,
      `select * from public.ageing('${org}', 'payable', '${to}')`,
    ]),
    ...who.customer.map(
      p => `select * from public.ledger('${org}', null, '${p}', '2023-02-01', '2023-06-30')`,
    ),
    ...items.map(i => `select * from public.stock_card('${org}', '${i}', '2023-02-01', '2023-06-30')`),
  ];
  /** Every line, entry, sync row, history row and report, and every note against the sum of its lines. */
  const exact = async () => {
    if (!fast) return;
    for (const q of reports) {
      const [a, b] = await Promise.all([old.query(q), fast.query(q)]);
      if (clean(a.rows) !== clean(b.rows)) stop(`this report differs: ${q}`);
    }
    await sound(fast).catch((e: Error) => stop(e.message));
  };

  const count = { saved: 0, refused: 0 };
  for (; step < run.before + run.after; step++) {
    if (step === run.before) {
      // The real migration, on books with work in them.
      fast = await run.copy(old);
      // Copying a database ends its connections.
      for (const db of [old, fast]) await signedIn(db, user);
      await fast.exec(migration());
      await fast.exec(
        `create or replace function private.note_after() returns integer language sql immutable set search_path = '' as $$ select ${run.noteAfter} $$`,
      );
      await exact();
    }
    const t = step < 20 || !all.length ? 0 : d.roll();
    let answer: string;
    if (t < 0.6) {
      const p = { id: d.uuid(), ...draft(step < 5 ? "purchase" : d.pick(often.split(" "))) };
      answer = await both("post_entry", [org, p]);
      if (!answer.startsWith("ERR")) {
        all.push({ ...p, version: 1 });
        // The same request again gives the first answer and changes nothing.
        if (d.maybe(0.05) && (await both("post_entry", [org, p])) !== answer)
          stop("a repeated request gave another answer");
      }
    } else if (t < 0.97) {
      const e = d.pick(all);
      if (t < 0.85) {
        const next = draft(e.kind),
          reprice = (r: Row) => ({
            ...r,
            ...("unit_cost" in r
              ? { unit_cost: d.int(50, 400) }
              : { unit_price: d.pick([100, 150, 199, 250]) }),
          });
        const p = {
          id: e.id,
          op_id: d.uuid(),
          version: e.version,
          date: d.maybe(0.6) ? e.date : next.date,
          memo: next.memo,
          input:
            d.maybe(0.5) && e.input.items ? { ...e.input, items: e.input.items.map(reprice) } : next.input,
        };
        answer = await both("update_entry", [org, p]);
        if (!answer.startsWith("ERR")) Object.assign(e, { date: p.date, input: p.input });
      } else if (t < 0.92) answer = await both("delete_entry", [org, e.id, e.version, d.uuid()]);
      else answer = await both("restore_entry", [org, e.id, d.uuid()]);
      if (!answer.startsWith("ERR")) e.version++;
    } else {
      // Closed and opened again, so that later work still has open days.
      answer = await both("close_books", [org, `2023-0${d.int(1, 3)}-15`, d.uuid()]);
      const p = { id: d.uuid(), ...draft("sale") };
      if (!(await both("post_entry", [org, p])).startsWith("ERR")) all.push({ ...p, version: 1 });
      await both("reopen_books", [org, d.uuid()]);
    }
    count[answer.startsWith("ERR") ? "refused" : "saved"]++;
    if (step % 15 === 14) await exact();
  }
  await exact();
  const noted = (
    await fast!.query(
      "select (select count(*) from private.positions)::int + (select count(*) from private.sold_positions)::int n",
    )
  ).rows[0]!.n as number;
  return { ...count, noted };
}
/** The stop check of the nightly backup: throws when a note differs from the sum of its lines, or anything else is wrong. */
export async function sound(db: Db) {
  const sql = audit()
    .replace(/^BEGIN READ ONLY;\s*$/m, "")
    .replace(/^SET LOCAL .*$/m, "")
    .replace(/^ROLLBACK;\s*$/m, "");
  const { row_counts: _, ...wrong } = (await db.query(sql)).rows[0]!.audit_counts as Record<string, number>;
  if (!("wrong_noted_positions" in wrong) || Object.values(wrong).some(n => n !== 0))
    throw new Error(`the audit found ${JSON.stringify(wrong)}`);
}

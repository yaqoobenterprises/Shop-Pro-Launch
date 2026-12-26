import { expect } from "vitest";
import { Book, type KnownPosition } from "../src/engine/book";
import {
  EngineError,
  type Draft,
  type Entry,
  type EntryKind,
  type Line,
  type Organization,
} from "../src/engine/types";
import { inputFromSql, inputToSql, object } from "../src/engine/validation";
import { parseQty } from "../src/lib/qty";
import { personBalances } from "../src/engine/reports";
import { engineRows } from "./engine-fixture";
import { rpc, report, uid, type Fixture } from "./fixture";

type Operation =
  | { type: "post"; draft: Draft; known?: KnownPosition }
  | {
      type: "update";
      id: string;
      date: string;
      input: unknown;
      version?: number;
    }
  | { type: "remove" | "restore"; id: string }
  | { type: "close"; date: string; id?: string; known?: KnownPosition }
  | { type: "reopen" };
type Failure = { code: string; message: string };
type Recorded = { operation: Operation; failure?: Failure };
type RawLine = Omit<Line, "qtyMilli"> & { qty: number | null };
interface DatabaseState {
  organization: Organization;
  entries: Entry[];
  lines: RawLine[];
  closings: unknown[];
  changes: unknown[];
}
interface Counts {
  seed: number;
  operations: number;
  edits: number;
  deletes: number;
  restores: number;
  rejections: number;
  acceptedEdits: number;
  acceptedDeletes: number;
  acceptedRestores: number;
  rejectionCodes: Record<string, number>;
}
const dates = ["2020-02-15", "2020-03-31", "2020-06-30"];
const kinds: EntryKind[] = [
  "sale",
  "purchase",
  "expense",
  "receive",
  "pay",
  "transfer",
  "owner_in",
  "owner_out",
  "loan_in",
  "loan_out",
  "stock_adjust",
  "opening",
  "journal",
  "sale_return",
  "purchase_return",
];
const key = (l: Line) =>
  JSON.stringify([
    l.account_id,
    l.person_id,
    l.item_id,
    l.qtyMilli,
    l.debit,
    l.credit,
  ]);
const known = (e: Entry): KnownPosition => ({
  no: e.no!,
  created_at: e.created_at,
});

function random(seed: number) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}
async function databaseState(f: Fixture): Promise<DatabaseState> {
  return (
    await f.db.query<{ state: DatabaseState }>(
      `select jsonb_build_object(
    'organization', (select to_jsonb(o) from public.organizations o where id=$1),
    'entries', (select coalesce(jsonb_agg(to_jsonb(e) order by no),'[]') from public.entries e where org_id=$1),
    'lines', (select coalesce(jsonb_agg(to_jsonb(l) order by id),'[]') from public.entry_lines l where org_id=$1),
    'closings', (select coalesce(jsonb_agg(to_jsonb(c) order by through),'[]') from public.closings c where org_id=$1),
    'changes', (select coalesce(jsonb_agg(to_jsonb(c) order by seq),'[]') from public.sync_changes c where org_id=$1)
  ) state`,
      [f.org],
    )
  ).rows[0]!.state;
}
function bookState(book: Book) {
  const keys = [...book.accounts.keys()].map((id) => `a:${id}`);
  for (const a of book.accounts.values())
    if (a.control)
      for (const p of book.people.keys()) keys.push(`p:${a.id}:${p}`);
  for (const id of book.items.keys()) keys.push(`i:${id}`);
  return structuredClone({
    organization: book.organization,
    entries: [...book.entries],
    lines: [...book.lines],
    indexes: keys.map((k) => [k, book.indexes.rows(k), book.indexes.sum(k)]),
  });
}
function assertLines(book: Book, state: DatabaseState, label: string) {
  expect(book.entries.size, label).toBe(state.entries.length);
  const lines = new Map<string, string[]>();
  for (const l of state.lines) {
    const values = lines.get(l.entry_id) ?? [];
    values.push(
      key({ ...l, qtyMilli: l.qty === null ? null : parseQty(String(l.qty)) }),
    );
    lines.set(l.entry_id, values);
  }
  for (const entry of state.entries) {
    const local = book.entries.get(entry.id);
    if (entry.kind !== "close")
      expect(local?.edit_version, `${label}: edit version`).toBe(entry.edit_version);
    expect(
      local?.amount,
      `${label}: amount for #${entry.no} ${entry.kind}`,
    ).toBe(entry.amount);
    expect(
      Boolean(local?.deleted_at),
      `${label}: deletion for #${entry.no}`,
    ).toBe(Boolean(entry.deleted_at));
    expect(
      (book.lines.get(entry.id) ?? []).map(key).sort(),
      `${label}: lines for #${entry.no} ${entry.kind}`,
    ).toEqual((lines.get(entry.id) ?? []).sort());
  }
}
function apply(book: Book, op: Operation): void {
  switch (op.type) {
    case "post":
      book.post(op.draft, op.known);
      break;
    case "update":
      book.update(op.id, {
        date: op.date,
        input: op.input,
        ...(op.version === undefined ? {} : { version: op.version }),
      });
      break;
    case "remove":
      book.remove(op.id);
      break;
    case "restore":
      book.restore(op.id);
      break;
    case "close":
      book.close(op.date, op.id!, op.known);
      break;
    case "reopen":
      book.reopen();
      break;
  }
}
async function execute(f: Fixture, state: DatabaseState, op: Operation) {
  const entry =
    "id" in op ? state.entries.find((e) => e.id === op.id) : undefined;
  switch (op.type) {
    case "post": {
      const e = await rpc<Entry>(f.db, "post_entry", f.org, {
        ...op.draft,
        input: inputToSql(op.draft.input),
      });
      op.known = known(e);
      break;
    }
    case "update":
      await rpc(f.db, "update_entry", f.org, {
        id: op.id,
        op_id: uid(),
        version: op.version ?? entry!.edit_version,
        date: op.date,
        memo: entry!.memo,
        input: inputToSql(op.input),
      });
      break;
    case "remove":
      await rpc(f.db, "delete_entry", f.org, op.id, entry!.edit_version, uid());
      break;
    case "restore":
      await rpc(f.db, "restore_entry", f.org, op.id, uid());
      break;
    case "close": {
      const e = await rpc<Entry>(f.db, "close_books", f.org, op.date, uid());
      op.id = e.id;
      op.known = known(e);
      break;
    }
    case "reopen":
      await rpc(f.db, "reopen_books", f.org, uid());
      break;
  }
}

export async function runScenario(
  f: Fixture,
  seed: number,
  assertBooks: (f: Fixture, book: Book) => Promise<void>,
) {
  const rng = random(seed);
  const pick = <T>(values: readonly T[]): T => {
    expect(values.length).toBeGreaterThan(0);
    return values[Math.floor(rng() * values.length)]!;
  };
  const shuffle = <T>(values: readonly T[]): T[] => {
    const out = [...values];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [out[i], out[j]] = [out[j]!, out[i]!];
    }
    return out;
  };
  const people = {
    customer: [f.people.customer!],
    supplier: [f.people.supplier!],
    lender: [f.people.lender!],
  };
  for (const kind of ["customer", "supplier", "lender"] as const)
    people[kind].push(
      (
        await rpc(f.db, "save_person", f.org, {
          id: uid(),
          kind,
          name: `Second ${kind}`,
        })
      ).id,
    );
  const secondItem = await rpc(f.db, "save_item", f.org, {
    id: uid(),
    name: "Second item",
    income_account_id: f.byCode[4020],
  });
  const items = [f.item, secondItem.id as string],
    bills = [uid(), uid()],
    cash = f.byRole.cash!,
    bank = f.byCode[1010]!,
    income = f.byCode[4010]!;
  const rows = await engineRows(f),
    book = new Book(rows, { today: "2020-12-31" });
  const operations: Recorded[] = [],
    checkpoints = new Map<
      number,
      { state: DatabaseState; balances: Record<string, unknown>[][] }
    >();
  const counts: Counts = {
    seed,
    operations: 0,
    edits: 0,
    deletes: 0,
    restores: 0,
    rejections: 0,
    acceptedEdits: 0,
    acceptedDeletes: 0,
    acceptedRestores: 0,
    rejectionCodes: {},
  };
  const editedKinds = new Set<EntryKind>(),
    deletedKinds = new Set<EntryKind>(),
    restoredKinds = new Set<EntryKind>();
  const changes = new Set<string>(),
    flips = new Set<EntryKind>();
  let state = await databaseState(f);
  const post = (
    kind: EntryKind,
    input: unknown,
    date = "2020-01-10",
  ): Operation => ({ type: "post", draft: { id: uid(), kind, input, date } });
  const quantity = () => pick([125, 500, 1000, 1125, 2375]);
  const amount = () => 1 + Math.floor(rng() * 9000);
  const journal = () => {
    const a = amount(),
      b = amount();
    return {
      lines: [
        {
          account_id: f.byRole.receivable,
          person_id: people.customer[0],
          debit: a,
          credit: 0,
        },
        {
          account_id: f.byRole.receivable,
          person_id: people.customer[1],
          debit: b,
          credit: 0,
        },
        { account_id: income, debit: 0, credit: a + b },
      ],
    };
  };
  const live = (kind?: EntryKind) =>
    state.entries.filter(
      (e) => !e.deleted_at && e.kind !== "close" && (!kind || e.kind === kind),
    );
  const randomPost = (
    kind = pick(kinds),
    date = `2020-${String(1 + Math.floor(rng() * 6)).padStart(2, "0")}-${String(10 + Math.floor(rng() * 15)).padStart(2, "0")}`,
  ): Operation => {
    const a = amount(),
      item = pick(items),
      qtyMilli = quantity();
    switch (kind) {
      case "sale":
        return post(
          kind,
          rng() < 0.5
            ? {
                amount: a,
                income_account_id: income,
                person_id: pick(people.customer),
              }
            : {
                items: [{ item_id: item, qtyMilli, unit_price: a }],
                person_id: pick(people.customer),
              },
          date,
        );
      case "purchase":
        return post(
          kind,
          {
            // Half the purchases carry the price of the whole row.
            items: [{ item_id: item, qtyMilli, unit_cost: a, ...(rng() < 0.5 ? { amount: amount() } : {}) }],
            person_id: pick(people.supplier),
          },
          date,
        );
      case "expense":
        return post(
          kind,
          {
            amount: a,
            expense_account_id: f.byCode[5020],
            person_id: pick(people.supplier),
            // Some record a monthly bill; a second one for the same month is refused.
            ...(rng() < 0.4 ? { bill_id: pick(bills), bill_month: date.slice(0, 7) } : {}),
          },
          date,
        );
      case "receive":
        return post(
          kind,
          {
            amount: a,
            money_account_id: cash,
            person_id: pick(people.customer),
          },
          date,
        );
      case "pay":
        return post(
          kind,
          {
            amount: a,
            money_account_id: cash,
            person_id: pick(people.supplier),
          },
          date,
        );
      case "transfer":
        return post(
          kind,
          { amount: a, from_account_id: cash, to_account_id: bank },
          date,
        );
      case "owner_in":
      case "owner_out":
        return post(kind, { amount: a, money_account_id: cash }, date);
      case "loan_in":
      case "loan_out":
        return post(
          kind,
          {
            amount: kind === "loan_in" ? 100000000 : a,
            money_account_id: cash,
            person_id: pick(people.lender),
          },
          kind === "loan_in" ? "2020-01-01" : date,
        );
      case "stock_adjust":
        return post(
          kind,
          { item_id: item, qtyMilli: rng() < 0.5 ? -qtyMilli : qtyMilli },
          date,
        );
      case "opening":
        return post(kind, { item_id: item, qtyMilli, unit_cost: a }, date);
      // Returns cover refunds and both settlement thresholds (dues first, then advance).
      case "sale_return": {
        // A third return a known sale, often with the same item on two rows.
        const sales = live("sale").filter((e) => Array.isArray(object(e.input).items));
        if (sales.length && rng() < 0.34) {
          const sale = pick(sales), i = object(inputFromSql(sale.input)), row = object((i.items as unknown[])[0]);
          const back = { item_id: row.item_id, qtyMilli: pick([125, 500, Number(row.qtyMilli)]), unit_price: row.unit_price };
          return post(kind, { items: rng() < 0.5 ? [back, { ...back }] : [back], sale_id: sale.id, person_id: i.person_id ?? null, money_account_id: i.money_account_id ?? null },
            sale.date > date ? sale.date : date);
        }
        const settle = rng() < 0.5 ? { money_account_id: cash } : { person_id: pick(people.customer) };
        return post(
          kind,
          rng() < 0.5
            ? { amount: a, income_account_id: income, ...settle }
            : { items: [{ item_id: item, qtyMilli, unit_price: rng() < 0.7 ? 1 + Math.floor(rng() * 1500) : a * 4 }], ...settle },
          date,
        );
      }
      case "purchase_return":
        return post(
          kind,
          {
            items: [{ item_id: item, qtyMilli, unit_cost: a }],
            ...(rng() < 0.5 ? { money_account_id: cash } : { person_id: pick(people.supplier) }),
          },
          date,
        );
      case "journal":
        return post(kind, journal(), date);
      default:
        throw new Error("Close uses its own RPC");
    }
  };
  // Seed both sides of each settlement threshold before choosing random mutations.
  const bootstrap: Operation[] = [
    post(
      "sale",
      {
        items: [{ item_id: f.item, qtyMilli: 1000, unit_price: 1000 }],
        money_account_id: cash,
      },
      "2020-01-01",
    ),
  ];
  for (const person_id of people.customer) {
    bootstrap.push(
      post(
        "receive",
        { amount: 20000, money_account_id: cash, person_id },
        "2020-01-02",
      ),
    );
    bootstrap.push(
      post(
        "sale",
        { amount: 30000, income_account_id: income, person_id },
        "2020-01-03",
      ),
    );
    bootstrap.push(
      post(
        "receive",
        { amount: 5000, money_account_id: cash, person_id },
        "2020-01-04",
      ),
    );
  }
  for (const person_id of people.supplier) {
    bootstrap.push(
      post(
        "pay",
        { amount: 20000, money_account_id: cash, person_id },
        "2020-01-02",
      ),
    );
    bootstrap.push(
      post(
        "expense",
        { amount: 30000, expense_account_id: f.byCode[5020], person_id },
        "2020-01-03",
      ),
    );
    bootstrap.push(
      post(
        "pay",
        { amount: 5000, money_account_id: cash, person_id },
        "2020-01-04",
      ),
    );
  }
  for (const person_id of people.lender) {
    bootstrap.push(
      post(
        "loan_in",
        { amount: 100000000, money_account_id: cash, person_id },
        "2020-01-01",
      ),
    );
    bootstrap.push(
      post(
        "loan_out",
        { amount: 1000, money_account_id: cash, person_id },
        "2020-01-10",
      ),
    );
  }
  // Batch 1 guards: returns need stock on hand (purchase returns) or earlier sales (counter returns),
  // so every item is bought and partly sold before the random operations start.
  for (const item_id of items) {
    bootstrap.push(post("purchase", { items: [{ item_id, qtyMilli: 50000, unit_cost: 1000 }], money_account_id: cash }, "2020-01-05"));
    bootstrap.push(post("sale", { items: [{ item_id, qtyMilli: 20000, unit_price: 1500 }], money_account_id: cash }, "2020-01-06"));
  }
  for (const kind of kinds) bootstrap.push(randomPost(kind, "2020-01-10"));
  const itemKinds: EntryKind[] = ["sale", "purchase", "journal"];
  const editKinds = [
    ...shuffle(kinds),
    ...shuffle(kinds),
    ...shuffle(itemKinds),
    ...shuffle(kinds.filter((k) => !itemKinds.includes(k))),
    pick(kinds),
  ];
  const deleteKinds = [...shuffle(kinds), ...shuffle(kinds).slice(0, 7)];
  const actions = shuffle([
    ...Array<"update">(38).fill("update"),
    ...Array<"remove">(19).fill("remove"),
    ...Array<"restore">(9).fill("restore"),
    ...Array<"post">(282).fill("post"),
  ]);
  let editIndex = 0,
    deleteIndex = 0;
  const visits = new Map<EntryKind, number>();
  const deleted = () =>
    state.entries.filter((e) => e.deleted_at && e.kind !== "close");
  const threshold = (e: Entry) => {
    const roles = {
      receive: ["receivable", 1],
      pay: ["payable", -1],
      sale: ["customer_advance", -1],
      expense: ["supplier_advance", 1],
    } as const;
    if (!(e.kind in roles)) return 0;
    const [role, sign] = roles[e.kind as keyof typeof roles],
      person = object(e.input).person_id;
    return Math.max(
      0,
      Number(
        state.lines
          .filter(
            (l) =>
              l.account_id === f.byRole[role] &&
              l.person_id === person &&
              (l.date < e.date || (l.date === e.date && l.entry_no! < e.no!)),
          )
          .reduce(
            (sum, l) =>
              sum + (BigInt(l.debit) - BigInt(l.credit)) * BigInt(sign),
            0n,
          ),
      ),
    );
  };
  const update = (): Operation => {
    const kind = editKinds[editIndex++]!,
      visit = visits.get(kind) ?? 0;
    visits.set(kind, visit + 1);
    const candidates = live(kind);
    expect(
      candidates.length,
      `seed ${seed}: live ${kind} for update`,
    ).toBeGreaterThan(0);
    const settlement = ["receive", "pay", "sale", "expense"].includes(kind);
    const positive = candidates.filter((e) => threshold(e) > 0);
    const e = pick(
      settlement && visit < 2 && positive.length ? positive : candidates,
    );
    let input = structuredClone(object(inputFromSql(e.input))),
      date = e.date;
    if (settlement && visit < 2) {
      const due = threshold(e),
        total = e.amount;
      input.amount =
        total > due && due > 0
          ? Math.max(1, Math.floor(due / 2))
          : due + amount();
      if (kind === "sale")
        input = {
          amount: input.amount,
          income_account_id: income,
          person_id: input.person_id,
        };
      if (due > 0) flips.add(kind);
      changes.add("amount");
    } else {
      const mode = settlement && kind !== "sale" && visit === 2 ? 1 : visit % 3;
      if (mode === 0) {
        const earlier = editIndex % 2 === 0;
        date = new Date(Date.parse(e.date) + (earlier ? -20 : 20) * 86400000)
          .toISOString()
          .slice(0, 10);
        changes.add(earlier ? "date-earlier" : "date-later");
      } else if (
        mode === 1 &&
        [
          "sale",
          "purchase",
          "expense",
          "receive",
          "pay",
          "loan_in",
          "loan_out",
        ].includes(kind)
      ) {
        const personKind = ["sale", "receive"].includes(kind)
          ? "customer"
          : ["loan_in", "loan_out"].includes(kind)
            ? "lender"
            : "supplier";
        input.person_id = people[personKind].find(
          (id) => id !== input.person_id,
        )!;
        changes.add("person");
      } else if (kind === "sale" || kind === "purchase") {
        const old = object(
          Array.isArray(input.items) ? input.items[0] : undefined,
        );
        const personKind = kind === "sale" ? "customer" : "supplier";
        input = {
          items: [
            {
              item_id: items.find((id) => id !== old.item_id)!,
              qtyMilli: quantity(),
              [kind === "sale" ? "unit_price" : "unit_cost"]: amount(),
            },
          ],
          person_id: people[personKind].find((id) => id !== input.person_id)!,
        };
        changes.add("person");
        changes.add("items");
      } else if (kind === "journal") {
        input = journal();
        changes.add("lines");
      } else if (
        kind === "stock_adjust" ||
        (kind === "opening" && "item_id" in input)
      ) {
        input = {
          item_id: pick(items),
          qtyMilli:
            kind === "stock_adjust" && rng() < 0.5 ? -quantity() : quantity(),
          unit_cost: amount(),
        };
        changes.add("items");
      } else {
        input.amount = amount();
        changes.add("amount");
      }
    }
    return { type: "update", id: e.id, date, input };
  };
  try {
    for (let n = 0; n < 400; n++) {
      let op: Operation;
      if (n < 40) op = bootstrap[n] ?? randomPost();
      else if (n === 200 || n === 390)
        op = { type: "close", date: "2020-03-31" };
      else if (n === 201) op = { type: "reopen" };
      else if (n === 391 || n === 394) {
        const e = pick(live().filter((e) => e.date <= "2020-03-31"));
        op = {
          type: "update",
          id: e.id,
          date: e.date,
          input: inputFromSql(e.input),
          ...(n === 394 ? { version: 2147483647 } : {}),
        };
      } else if (n === 392)
        op = {
          type: "remove",
          id: pick(live().filter((e) => e.date <= "2020-03-31")).id,
        };
      else if (n === 393)
        op = {
          type: "restore",
          id: pick(deleted().filter((e) => e.date <= "2020-03-31")).id,
        };
      else if (n === 395) op = randomPost("owner_in", "2020-03-31");
      else if (n === 396)
        op = post(
          "journal",
          {
            lines: [
              { account_id: cash, debit: 99999999999, credit: 0 },
              {
                account_id: f.byRole.receivable,
                person_id: people.customer[0],
                debit: 0,
                credit: 99999999999,
              },
            ],
          },
          "2020-06-29",
        );
      else if (n > 390) op = randomPost("owner_in", "2020-06-15");
      else {
        let action = actions.shift()!;
        if (action === "restore" && !deleted().length) {
          const next = actions.indexOf("remove");
          expect(next).toBeGreaterThanOrEqual(0);
          actions[next] = "restore";
          action = "remove";
        }
        if (action === "update") op = update();
        else if (action === "remove") {
          const kind = deleteKinds[deleteIndex++]!;
          op = { type: "remove", id: pick(live(kind)).id };
        } else if (action === "restore")
          op = { type: "restore", id: pick(deleted()).id };
        else op = randomPost();
      }
      const target =
        "id" in op ? state.entries.find((e) => e.id === op.id) : undefined;
      const label = JSON.stringify({
        seed,
        operation: n + 1,
        request: op,
        target: target && {
          no: target.no,
          kind: target.kind,
          date: target.date,
          input: target.input,
        },
      });
      counts.operations++;
      if (op.type === "update") {
        counts.edits++;
        editedKinds.add(target!.kind);
      }
      if (op.type === "remove") {
        counts.deletes++;
        deletedKinds.add(target!.kind);
      }
      if (op.type === "restore") {
        counts.restores++;
        restoredKinds.add(target!.kind);
      }
      const beforeSql = state,
        beforeBook = bookState(book);
      let failure: Failure | undefined;
      try {
        await execute(f, state, op);
      } catch (error) {
        const sql = error as { hint?: string; message: string };
        expect(sql.hint, label).toBeTruthy();
        failure = { code: sql.hint!, message: sql.message };
      }
      state = await databaseState(f);
      if (failure) {
        counts.rejections++;
        counts.rejectionCodes[failure.code] =
          (counts.rejectionCodes[failure.code] ?? 0) + 1;
        expect(state, `${label}: SQL rejection rollback`).toEqual(beforeSql);
        expect(() => apply(book, op), label).toThrow(
          expect.objectContaining(failure),
        );
        expect(bookState(book), `${label}: engine rejection rollback`).toEqual(
          beforeBook,
        );
      } else {
        try {
          apply(book, op);
        } catch (error) {
          const e = error as EngineError;
          throw new Error(
            `${label}: SQL accepted, engine rejected ${e.code}: ${e.message}`,
            { cause: error },
          );
        }
      }
      if (op.type === "update" && !failure) counts.acceptedEdits++;
      if (op.type === "remove" && !failure) counts.acceptedDeletes++;
      if (op.type === "restore" && !failure) counts.acceptedRestores++;
      operations.push({ operation: op, failure });
      if ((n + 1) % 50 === 0) {
        assertLines(book, state, `seed ${seed}, checkpoint ${n + 1}`);
        const balances = [];
        for (const to of dates) {
          const result = await report(f.db, "person_balances", f.org, to);
          expect(personBalances(book, to), label).toEqual(result);
          balances.push(result);
        }
        checkpoints.set(n + 1, { state, balances });
      }
    }
  } catch (error) {
    console.info(`Seed ${seed} stopped: ${JSON.stringify(counts)}`);
    throw error;
  }
  console.info(`Seed ${seed}: ${JSON.stringify(counts)}`);
  expect(counts.operations).toBe(400);
  expect(counts.edits).toBe(40);
  expect(counts.deletes).toBe(20);
  expect(counts.restores).toBe(10);
  expect([...editedKinds].sort()).toEqual([...kinds].sort());
  expect([...deletedKinds].sort()).toEqual([...kinds].sort());
  expect(restoredKinds.size).toBeGreaterThanOrEqual(4);
  expect([...changes].sort()).toEqual([
    "amount",
    "date-earlier",
    "date-later",
    "items",
    "lines",
    "person",
  ]);
  expect([...flips].sort()).toEqual(["expense", "pay", "receive", "sale"]);
  expect(checkpoints.size).toBe(8);
  await assertBooks(f, book);
  const replay = new Book(rows, { today: "2020-12-31" });
  for (const [n, record] of operations.entries()) {
    if (record.failure) {
      const before = bookState(replay);
      expect(() => apply(replay, record.operation)).toThrow(
        expect.objectContaining(record.failure),
      );
      expect(bookState(replay)).toEqual(before);
    } else apply(replay, record.operation);
    const checkpoint = checkpoints.get(n + 1);
    if (checkpoint) {
      assertLines(
        replay,
        checkpoint.state,
        `seed ${seed}, replay checkpoint ${n + 1}`,
      );
      dates.forEach((to, i) =>
        expect(personBalances(replay, to)).toEqual(checkpoint.balances[i]),
      );
    }
  }
  await assertBooks(f, replay);
  await assertBooks(
    f,
    new Book(await engineRows(f, true), { today: "2020-12-31" }),
  );
  return counts;
}

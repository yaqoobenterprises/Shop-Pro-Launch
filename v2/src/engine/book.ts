import type {
  Account,
  AccountRole,
  AccountType,
  Bill,
  Draft,
  Entry,
  Item,
  Line,
  Organization,
  Person,
  PersonKind,
} from "./types";
import { kinds } from "./types";
import { derive } from "./derive";
import { LineIndexes, compare, position } from "./indexes";
import { fail, LIMIT, safe, type StockState } from "./math";
import { displayDate, object, refs, uuid, validDate } from "./validation";

export interface BookRows {
  organization: Organization;
  accounts: Account[];
  people: Person[];
  items: Item[];
  /** Monthly bills ride along for the screens; they never change the books. */
  bills?: Bill[];
  entries?: Entry[];
  lines?: Line[];
}
export interface BookOptions {
  today?: string;
  now?: () => string;
}
export interface KnownPosition {
  no: number;
  created_at: string;
}
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v).sort(([a], [b]) => a.localeCompare(b)),
        )
      : v,
  );
const lineSignature = (lines: Line[]) =>
  lines
    .map((l) =>
      JSON.stringify([
        l.account_id,
        l.person_id,
        l.item_id,
        l.qtyMilli,
        l.debit,
        l.credit,
      ]),
    )
    .sort()
    .join(";");

/** Provisional accounting only. No persistence, authorization or network side effects. */
export class Book {
  readonly organization: Organization;
  readonly accounts: Map<string, Account>;
  readonly people: Map<string, Person>;
  readonly items: Map<string, Item>;
  readonly bills: Map<string, Bill>;
  readonly entries = new Map<string, Entry>();
  readonly lines = new Map<string, Line[]>();
  readonly indexes = new LineIndexes();
  private roles = new Map<AccountRole, Account>();
  private dependencies = new Map<string, Set<string>>();
  /** Which of those sets belong to these books alone. The rest are shared with a copy and are copied before a change. */
  private owned = new Set<string>();
  private posted = new Map<string, { hash: string; result: Entry }>();
  private undo?: Map<string, { entry?: Entry; lines?: Line[] }>;
  private clock: () => string;
  readonly today: string;
  constructor(rows: BookRows, options: BookOptions = {}) {
    this.organization = structuredClone(rows.organization);
    const scoped = <T extends { org_id: string; id: string }>(values: T[]) =>
      new Map(
        values
          .filter((v) => v.org_id === rows.organization.id)
          .map((v) => [v.id, structuredClone(v)]),
      );
    this.accounts = scoped(rows.accounts);
    this.people = scoped(rows.people);
    this.items = scoped(rows.items);
    this.bills = scoped(rows.bills ?? []);
    for (const a of this.accounts.values())
      if (a.role) this.roles.set(a.role, a);
    this.clock = options.now ?? (() => new Date().toISOString());
    this.today =
      options.today ??
      new Intl.DateTimeFormat("en-CA", {
        timeZone: rows.organization.timezone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date(this.clock()));
    const supplied = new Map<string, Line[]>();
    for (const l of rows.lines ?? [])
      if (l.org_id === rows.organization.id)
        supplied.set(l.entry_id, [
          ...(supplied.get(l.entry_id) ?? []),
          structuredClone(l),
        ]);
    for (const source of [...(rows.entries ?? [])]
      .filter((e) => e.org_id === rows.organization.id)
      .sort(compare)) {
      const e = structuredClone(source);
      if (e.no !== null) safe(e.no);
      safe(e.amount);
      this.entries.set(e.id, e);
      this.references(e, true);
      if (e.deleted_at) this.lines.set(e.id, []);
      else if (supplied.has(e.id)) this.setLines(e, supplied.get(e.id)!);
      else if (e.kind === "close") this.deriveClose(e);
      else {
        const result = derive(this, e);
        e.amount = result.amount;
        this.setLines(e, result.lines);
      }
    }
  }
  roleAccount(role: AccountRole): Account {
    return (
      this.roles.get(role) ??
      fail("setup", "Set up the business accounts first")
    );
  }
  /** A copy that can be changed without touching these books. Entries, lines and index trees are never changed in
   *  place, so both share them and a copy of 10,000 entries is ready in about a millisecond. `records` replaces the
   *  accounts, people, items, bills or the business itself. */
  fork(records: Partial<Omit<BookRows, "entries" | "lines">> = {}, options: BookOptions = {}): Book {
    const copy = new Book({ organization: records.organization ?? this.organization, accounts: [], people: [], items: [] },
      { today: options.today ?? this.today, now: options.now ?? this.clock });
    const own = copy as { -readonly [K in keyof Book]: Book[K] };
    const byId = <T extends { id: string }>(rows: T[] | undefined, mine: Map<string, T>) => rows ? new Map(rows.map((r) => [r.id, r])) : new Map(mine);
    own.accounts = byId(records.accounts, this.accounts);
    own.people = byId(records.people, this.people);
    own.items = byId(records.items, this.items);
    own.bills = byId(records.bills, this.bills);
    own.entries = new Map(this.entries);
    own.lines = new Map(this.lines);
    own.indexes = this.indexes.fork();
    for (const a of copy.accounts.values()) if (a.role) copy.roles.set(a.role, a);
    copy.dependencies = new Map(this.dependencies);
    this.owned.clear();
    return copy;
  }
  /** Puts entries in exactly as the server has them, lines included, and takes `gone` out. Nothing is worked out again. */
  load(rows: { entry: Entry; lines: Line[] }[], gone: string[] = []) {
    let last: Entry | undefined, inOrder = true;
    for (last of this.entries.values());
    const drop = (old: Entry) => { this.clearLines(old); this.references(old, false); };
    for (const id of gone) {
      const old = this.entries.get(id);
      if (!old) continue;
      drop(old);
      this.entries.delete(id);
      this.lines.delete(id);
    }
    for (const { entry, lines } of [...rows].sort((a, b) => compare(a.entry, b.entry))) {
      const old = this.entries.get(entry.id);
      if (old) {
        drop(old);
        if (compare(old, entry)) inOrder = false;
      } else if (last && compare(last, entry) > 0) inOrder = false;
      else last = entry;
      this.entries.set(entry.id, entry);
      this.references(entry, true);
      if (entry.deleted_at) this.lines.set(entry.id, []);
      else this.setLines(entry, lines);
    }
    if (inOrder) return;
    const sorted = [...this.entries.values()].sort(compare);
    this.entries.clear();
    for (const e of sorted) this.entries.set(e.id, e);
  }
  account(
    id: string | null,
    expected?: AccountType,
    ordinary = false,
  ): Account {
    const a = id ? this.accounts.get(id) : undefined;
    if (
      !a ||
      (expected && a.type !== expected) ||
      (ordinary && a.role !== null)
    )
      fail("account", "Choose an account");
    return a;
  }
  moneyAccount(id: string | null): Account {
    const a = id ? this.accounts.get(id) : undefined;
    if (!a || (a.role !== "cash" && a.role !== "bank"))
      fail("money_account", "Choose cash or a bank account");
    return a;
  }
  person(id: string | null, kind: PersonKind): Person {
    const p = id ? this.people.get(id) : undefined;
    if (!p || p.kind !== kind) fail("person", `Choose a ${kind}`);
    return p;
  }
  item(id: string | null): Item {
    return (
      (id ? this.items.get(id) : undefined) ?? fail("item", "Choose an item")
    );
  }
  controlPerson(a: Account, person: string | null) {
    if (a.control) this.person(person, a.control);
    else if (person) fail("person", "Choose an account for this person");
  }
  balance(
    account: string,
    person: string | null = null,
    before?: Entry,
  ): number {
    return this.indexes.sum(
      person ? `p:${account}:${person}` : `a:${account}`,
      before ? `${position(before)}|` : undefined,
    ).value;
  }
  stock(item: string, before?: Entry): StockState {
    const s = this.indexes.sum(
      `i:${item}`,
      before ? `${position(before)}|` : undefined,
    );
    return {
      qtyMilli: s.qtyMilli,
      value: s.value,
      lastValue: s.last?.debit ?? 0,
      lastQtyMilli: s.last?.qtyMilli ?? 0,
    };
  }
  private remember(id: string) {
    if (this.undo && !this.undo.has(id))
      this.undo.set(id, {
        entry: this.entries.get(id),
        lines: this.lines.get(id),
      });
  }
  private references(e: Entry, add: boolean) {
    for (const key of [
      ...e.person_ids.map((id) => `p:${id}`),
      ...e.item_ids.map((id) => `i:${id}`),
    ]) {
      let ids = this.dependencies.get(key);
      if (!ids || !this.owned.has(key)) {
        this.dependencies.set(key, (ids = new Set(ids)));
        this.owned.add(key);
      }
      if (add) ids.add(e.id);
      else ids.delete(e.id);
    }
  }
  private setLines(e: Entry, lines: Line[]) {
    this.lines.set(e.id, lines);
    for (const l of lines) this.indexes.put(e, l);
  }
  private clearLines(e: Entry) {
    for (const l of this.lines.get(e.id) ?? []) this.indexes.delete(e, l);
    this.lines.set(e.id, []);
  }
  private transaction<T>(fn: () => T): T {
    this.undo = new Map();
    this.indexes.begin();
    const lock = this.organization.lock_date;
    try {
      const result = fn();
      this.indexes.commit();
      this.undo = undefined;
      return structuredClone(result);
    } catch (error) {
      this.indexes.rollback();
      this.organization.lock_date = lock;
      for (const [id, old] of this.undo!) {
        const current = this.entries.get(id);
        if (current) this.references(current, false);
        if (old.entry) {
          this.entries.set(id, old.entry);
          this.references(old.entry, true);
        } else this.entries.delete(id);
        if (old.lines) this.lines.set(id, old.lines);
        else this.lines.delete(id);
      }
      this.undo = undefined;
      throw error;
    }
  }
  private checkDate(date: unknown) {
    if (!validDate(date)) fail("date", "Choose a date");
    if (date > this.today) fail("date_future", "Dates can't be in the future");
    if (date < "2000-01-01") fail("date", "Choose a date after 2000");
    if (this.organization.lock_date && date <= this.organization.lock_date)
      fail(
        "date_locked",
        `Books are closed through ${displayDate(this.organization.lock_date)}`,
      );
  }
  private checkInput(input: unknown, old: unknown = {}) {
    const ids = refs(input, "account_id"),
      items = refs(input, "item_id"),
      people = refs(input, "person_id");
    const oldIds = refs(old, "account_id"),
      oldItems = refs(old, "item_id"),
      oldPeople = refs(old, "person_id");
    for (const id of items) {
      const i = this.items.get(id);
      if (i) ids.push(i.income_account_id);
    }
    for (const id of oldItems) {
      const i = this.items.get(id);
      if (i) oldIds.push(i.income_account_id);
    }
    for (const [records, next, previous] of [
      [this.accounts, ids, oldIds],
      [this.people, people, oldPeople],
      [this.items, items, oldItems],
    ] as const) {
      for (const id of next) {
        const r = records.get(id);
        if (r?.archived_at && !previous.includes(id))
          fail("archived", `${r.name} is archived`);
      }
    }
    for (const id of people)
      if (!this.people.has(id)) fail("person", "Choose a person");
  }
  private note(memo?: string) {
    if ([...(memo ?? "")].length > 200)
      fail("memo", "Keep the note within 200 characters");
  }
  private refsFor(e: Entry) {
    return {
      person_id: uuid(object(e.input), "person_id"),
      person_ids: refs(e.input, "person_id"),
      item_ids: refs(e.input, "item_id"),
    };
  }
  private rebuild(
    from: Entry,
    people: string[],
    items: string[],
    edited: string,
  ) {
    const ids = new Set([edited]);
    for (const key of [
      ...people.map((p) => `p:${p}`),
      ...items.map((i) => `i:${i}`),
    ])
      for (const id of this.dependencies.get(key) ?? []) ids.add(id);
    const chain = [...ids]
      .map((id) => this.entries.get(id)!)
      .filter(
        (e) =>
          e && !e.deleted_at && e.kind !== "close" && compare(e, from) >= 0,
      )
      .sort(compare);
    for (const old of chain) {
      this.remember(old.id);
      this.clearLines(old);
      const result = derive(this, old),
        prior = this.undo!.get(old.id)!.lines ?? [];
      const changed =
        result.amount !== old.amount ||
        lineSignature(result.lines) !== lineSignature(prior);
      const e = {
        ...old,
        amount: result.amount,
        pending: old.pending || changed,
        version: old.version + (old.id !== edited && changed ? 1 : 0),
      };
      this.entries.set(e.id, e);
      this.setLines(e, result.lines);
    }
    this.checkPeople(people);
  }
  private checkPeople(people: string[]) {
    const failures: { e: Entry; a: Account; p: Person }[] = [];
    for (const id of new Set(people))
      for (const a of this.accounts.values())
        if (a.control) {
          let balance = 0n,
            entry: string | null = null,
            current: Entry | undefined;
          for (const l of this.indexes.rows(`p:${a.id}:${id}`)) {
            if (entry !== l.entry_id && current && balance < 0n) {
              failures.push({ e: current, a, p: this.people.get(id)! });
              break;
            }
            entry = l.entry_id;
            current = this.entries.get(entry)!;
            balance +=
              (BigInt(l.debit) - BigInt(l.credit)) *
              (a.normal === "dr" ? 1n : -1n);
          }
          if (
            current &&
            balance < 0n &&
            !failures.some((f) => f.a.id === a.id && f.p.id === id)
          )
            failures.push({ e: current, a, p: this.people.get(id)! });
        }
    failures.sort((a, b) => compare(a.e, b.e) || a.a.id.localeCompare(b.a.id));
    const f = failures[0];
    if (f)
      fail(
        "below_zero",
        `${f.p.name}'s ${f.a.name.toLowerCase()} would go below zero on ${displayDate(f.e.date)}`,
      );
  }
  /** Optional server position permits deterministic replay of already-numbered operations. */
  post(draft: Draft, known?: KnownPosition): Entry {
    const id = uuid(object(draft), "id");
    if (!id) fail("invalid", "Choose a request ID");
    const hash = canonical(draft),
      replay = this.posted.get(id);
    if (replay) {
      if (replay.hash !== hash)
        fail("idempotency", "This request was already used");
      return structuredClone(replay.result);
    }
    if (!kinds.includes(draft.kind) || draft.kind === "close")
      fail("kind", "Choose an entry type");
    if (this.entries.has(id)) fail("duplicate_id", "Try again");
    this.checkDate(draft.date);
    this.note(draft.memo);
    if ([...(draft.device_id ?? "")].length > 64)
      fail("invalid", "Keep the device name within 64 characters");
    const input = structuredClone(draft.input === undefined ? {} : draft.input);
    this.checkInput(input);
    const created_at = known?.created_at ?? draft.created_at ?? this.clock();
    const e: Entry = {
      id,
      org_id: this.organization.id,
      no: known?.no ?? null,
      date: draft.date,
      kind: draft.kind,
      memo: draft.memo ?? "",
      input,
      person_id: null,
      person_ids: [],
      item_ids: [],
      amount: 0,
      device_id: draft.device_id ?? null,
      created_by: null,
      created_at,
      updated_at: created_at,
      version: 1,
      edit_version: 1,
      deleted_at: null,
      pending: true,
    };
    Object.assign(e, this.refsFor(e));
    const result = this.transaction(() => {
      this.remember(id);
      this.entries.set(id, e);
      this.references(e, true);
      this.rebuild(e, e.person_ids, e.item_ids, id);
      return this.entries.get(id)!;
    });
    this.posted.set(id, { hash, result });
    return structuredClone(result);
  }
  private editable(id: string, deleted = false): Entry {
    const e = this.entries.get(id);
    if (!e || Boolean(e.deleted_at) !== deleted)
      fail(
        "not_found",
        deleted
          ? "This deleted entry no longer exists"
          : "This entry no longer exists",
      );
    if (e.kind === "close")
      fail("locked", "Reopen the books to change a closing entry");
    return e;
  }
  update(
    id: string,
    draft: Partial<Omit<Draft, "id">> & { version?: number },
  ): Entry {
    const old = this.editable(id);
    if (draft.version !== undefined && draft.version !== old.edit_version)
      fail("conflict", "Changed on another device");
    if (draft.kind !== undefined && draft.kind !== old.kind)
      fail("kind", "The entry type cannot change");
    const e = {
      ...old,
      ...draft,
      id,
      pending: true,
      version: old.version + 1,
      edit_version: old.edit_version + 1,
      updated_at: this.clock(),
    };
    this.checkDate(old.date);
    this.checkDate(e.date);
    this.note(e.memo);
    this.checkInput(e.input, old.input);
    Object.assign(e, this.refsFor(e));
    return this.transaction(() => {
      this.remember(id);
      this.clearLines(old);
      this.references(old, false);
      this.entries.set(id, e);
      this.references(e, true);
      this.rebuild(
        { ...old, date: old.date < e.date ? old.date : e.date },
        [...old.person_ids, ...e.person_ids],
        [...old.item_ids, ...e.item_ids],
        id,
      );
      return this.entries.get(id)!;
    });
  }
  remove(id: string): Entry {
    const old = this.editable(id);
    this.checkDate(old.date);
    return this.transaction(() => {
      this.remember(id);
      this.clearLines(old);
      const e = {
        ...old,
        deleted_at: this.clock(),
        pending: true,
        version: old.version + 1,
        edit_version: old.edit_version + 1,
      };
      this.entries.set(id, e);
      this.rebuild(e, e.person_ids, e.item_ids, id);
      return e;
    });
  }
  restore(id: string): Entry {
    const old = this.editable(id, true);
    this.checkDate(old.date);
    return this.transaction(() => {
      this.remember(id);
      const e = {
        ...old,
        deleted_at: null,
        pending: true,
        version: old.version + 1,
        edit_version: old.edit_version + 1,
      };
      this.entries.set(id, e);
      this.rebuild(e, e.person_ids, e.item_ids, id);
      return this.entries.get(id)!;
    });
  }
  private deriveClose(e: Entry) {
    const lines: Line[] = [];
    let net = 0n;
    const put = (account_id: string, value: bigint) => {
      let left = value < 0n ? -value : value;
      while (left) {
        const chunk = Number(left > BigInt(LIMIT) ? BigInt(LIMIT) : left);
        lines.push({
          id: lines.length + 1,
          org_id: e.org_id,
          entry_id: e.id,
          entry_no: e.no,
          date: e.date,
          account_id,
          person_id: null,
          item_id: null,
          qtyMilli: null,
          debit: value < 0n ? chunk : 0,
          credit: value > 0n ? chunk : 0,
        });
        left -= BigInt(chunk);
      }
    };
    for (const a of this.accounts.values())
      if (a.type === "income" || a.type === "expense") {
        const s = this.indexes.sum(`a:${a.id}`, `${e.date}|\uffff`),
          balance = BigInt(s.value);
        put(a.id, balance);
        net -= balance;
      }
    put(this.roleAccount("profit").id, net);
    e.amount = safe(net < 0n ? -net : net);
    this.setLines(e, lines);
  }
  /** Closing replay is pure accounting; the server still authorizes and commits closes. */
  close(through: string, id: string, known?: KnownPosition): Entry {
    this.checkDate(through);
    return this.transaction(() => {
      this.remember(id);
      if (this.entries.has(id)) fail("duplicate_id", "Try again");
      const now = known?.created_at ?? this.clock();
      const e: Entry = {
        id,
        org_id: this.organization.id,
        no: known?.no ?? null,
        date: through,
        kind: "close",
        memo: "",
        input: {},
        person_id: null,
        person_ids: [],
        item_ids: [],
        amount: 0,
        device_id: null,
        created_by: null,
        created_at: now,
        updated_at: now,
        version: 1,
        edit_version: 1,
        deleted_at: null,
        pending: true,
      };
      this.entries.set(id, e);
      this.deriveClose(e);
      this.organization.lock_date = through;
      return e;
    });
  }
  reopen(): Entry {
    const old = [...this.entries.values()]
      .filter((e) => e.kind === "close" && !e.deleted_at)
      .sort(compare)
      .at(-1);
    if (!old) fail("not_closed", "Books are not closed");
    return this.transaction(() => {
      this.remember(old.id);
      this.clearLines(old);
      // Mirrors reopen_books: the changed edit_version records the reopen in entry history.
      const e = { ...old, edit_version: old.edit_version + 1, deleted_at: this.clock(), pending: true };
      this.entries.set(e.id, e);
      this.organization.lock_date =
        [...this.entries.values()]
          .filter((e) => e.kind === "close" && !e.deleted_at)
          .sort(compare)
          .at(-1)?.date ?? null;
      return e;
    });
  }
}

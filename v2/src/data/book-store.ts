import { Book } from "../engine/book";
import {
  EngineError,
  type Account,
  type Bill,
  type Draft,
  type Entry,
  type Item,
  type Organization,
  type Person,
} from "../engine/types";
import { safe } from "../engine/math";
import { inputFromSql, inputToSql, object } from "../engine/validation";
import { parseQty } from "../lib/qty";
import { Atom } from "./observable";
import { heldItems, nextCreatedAt, ordered, target } from "./outbox";
import { AppError } from "./supabase";
import type { LocalStore } from "./store";
import type {
  EditBase,
  LocalState,
  OutboxItem,
  PendingEntry,
  PullPage,
  ServerEntry,
  WriteFunction,
} from "./types";

export function serverEntry(row: ServerEntry): Entry {
  safe(row.amount);
  if (row.no === null || !Number.isSafeInteger(row.no) || row.no <= 0)
    throw new AppError(
      "sync_data",
      "The server returned an invalid entry number",
    );
  return { ...row, pending: false, input: inputFromSql(row.input) };
}
const upsert = <T extends { id: string }>(rows: T[], row: T) => {
  const at = rows.findIndex((r) => r.id === row.id);
  if (at < 0) rows.push(row);
  else rows[at] = row;
};
export function saveServerEntry(state: LocalState, row: ServerEntry) {
  if (
    row.org_id !== state.meta.orgId ||
    row.lines.some(
      (l) => l.org_id !== state.meta.orgId || l.entry_id !== row.id,
    )
  )
    throw new AppError(
      "sync_scope",
      "The server returned another business's data",
    );
  serverEntry(row);
  for (const l of row.lines) {
    safe(l.debit);
    safe(l.credit);
    if (l.qty !== null) parseQty(String(l.qty));
  }
  const old = state.entries.find((r) => r.id === row.id);
  if (old?.server && old.server.version > row.version) return;
  upsert(state.entries, { ...old, id: row.id, server: row });
}
export function applyPage(state: LocalState, page: PullPage) {
  if (
    !page.organization ||
    page.organization.id !== state.meta.orgId ||
    !Number.isSafeInteger(page.cursor) ||
    page.cursor < state.meta.cursor ||
    typeof page.more !== "boolean"
  )
    throw new AppError("sync_data", "The server returned an invalid sync page");
  const bills = page.bills ?? [];
  for (const rows of [page.accounts, page.people, page.items, bills, page.entries])
    if (!Array.isArray(rows) || rows.some((r) => r.org_id !== state.meta.orgId))
      throw new AppError(
        "sync_scope",
        "The server returned another business's data",
      );
  state.organizations = [page.organization];
  for (const a of page.accounts) upsert(state.accounts, a);
  for (const p of page.people) upsert(state.people, p);
  for (const i of page.items) {
    safe(i.sale_price);
    upsert(state.items, i);
  }
  state.bills ??= [];
  for (const b of bills) {
    if (b.amount !== null) safe(b.amount);
    if (b.next_amount !== null) safe(b.next_amount);
    upsert(state.bills, b);
  }
  for (const e of page.entries) saveServerEntry(state, e);
  // The store commits the page and cursor in the same transaction.
  state.meta.cursor = page.cursor;
  persistProjection(state);
}

function pendingMaster(state: LocalState, item: OutboxItem) {
  const p = object(item.args.p),
    id = p.id as string;
  const metadata = {
    id,
    org_id: state.meta.orgId,
    created_at: item.created_at,
    updated_at: item.created_at,
    version: 0,
  };
  const archived = (old: { archived_at: string | null } | undefined) =>
    p.archived === true
      ? item.created_at
      : p.archived === false
        ? null
        : (old?.archived_at ?? null);
  if (item.fn === "save_person") {
    const old = state.people.find((r) => r.id === id);
    upsert(state.people, {
      phone: null,
      note: null,
      photo_path: null,
      ...old,
      ...p,
      ...metadata,
      name: String(p.name ?? old?.name ?? "").trim(),
      kind: p.kind ?? old?.kind,
      archived_at: archived(old),
    } as Person);
  } else if (item.fn === "save_account") {
    const old = state.accounts.find((r) => r.id === id),
      type = p.bank ? "asset" : (p.type ?? old?.type);
    upsert(state.accounts, {
      code: 0,
      control: null,
      role: p.bank ? "bank" : null,
      is_system: false,
      ...old,
      ...p,
      ...metadata,
      type,
      normal:
        old?.role === "drawings" || type === "asset" || type === "expense"
          ? "dr"
          : "cr",
      name: String(p.name ?? old?.name ?? "").trim(),
      archived_at: archived(old),
    } as Account);
  } else if (item.fn === "save_item") {
    const old = state.items.find((r) => r.id === id);
    const sale_price = safe((p.sale_price ?? old?.sale_price ?? 0) as number);
    upsert(state.items, {
      sku: null,
      unit: "pcs",
      ...old,
      ...p,
      ...metadata,
      name: String(p.name ?? old?.name ?? "").trim(),
      sale_price,
      archived_at: archived(old),
    } as Item);
  } else if (item.fn === "save_bill") {
    state.bills ??= [];
    const old = state.bills.find((r) => r.id === id);
    upsert(state.bills, {
      person_id: null,
      amount: null,
      next_amount: null,
      next_from: null,
      note: null,
      ...old,
      ...p,
      ...metadata,
      name: String(p.name ?? old?.name ?? "").trim(),
      archived_at: archived(old),
    } as Bill);
  } else if (item.fn === "save_organization" && state.organizations[0]) {
    state.organizations[0] = {
      ...state.organizations[0],
      ...p,
      id: state.meta.orgId,
    } as Organization;
  }
}
/** Today's date where the business is, whatever this device's own time zone. */
const businessDay = (timeZone: string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
export function project(source: LocalState): {
  book: Book | null;
  held: Set<string>;
  unapplied: Set<string>;
} {
  const held = heldItems(source.outbox, source),
    unapplied = new Set<string>(),
    organization = source.organizations[0];
  if (!organization) return { book: null, held, unapplied };
  const state = structuredClone(source);
  // Master records are replayed in queue order; they remain separate from server rows.
  for (const item of ordered(state.outbox))
    if (item.status !== "rejected" && !held.has(item.op_id))
      pendingMaster(state, item);
  const entries = state.entries.flatMap((r) =>
    r.server ? [serverEntry(r.server)] : [],
  );
  const lines = state.entries.flatMap(
    (r) =>
      r.server?.lines.map((l) => ({
        ...l,
        qtyMilli: l.qty === null ? null : parseQty(String(l.qty)),
      })) ?? [],
  );
  let now = organization.updated_at;
  const today = businessDay(organization.timezone);
  const book = new Book(
    {
      organization: state.organizations[0]!,
      accounts: state.accounts,
      people: state.people,
      items: state.items,
      bills: state.bills ?? [],
      entries,
      lines,
    },
    { now: () => now, today },
  );
  for (const item of ordered(state.outbox)) {
    if (item.status === "rejected" || held.has(item.op_id)) continue;
    now = item.created_at;
    const p = object(item.args.p),
      id = target(item)!;
    try {
      if (item.fn === "post_entry") {
        // A lost-response post may already have arrived through pull. Keep its key
        // queued for authoritative replay, but do not post a second local copy.
        if (!book.entries.has(id))
          book.post({
            ...p,
            input: inputFromSql(p.input),
            created_at: typeof p.created_at === "string" ? p.created_at : item.created_at,
          } as unknown as Draft);
      } else if (item.fn === "update_entry")
        book.update(id, {
          date: p.date as string,
          memo: p.memo as string,
          input: inputFromSql(p.input),
        });
      else if (item.fn === "delete_entry") book.remove(id);
      else if (item.fn === "restore_entry") book.restore(id);
    } catch {
      unapplied.add(item.op_id);
    } // Keep the complete draft for the server/review.
  }
  return { book, held, unapplied };
}
export function persistProjection(state: LocalState) {
  for (const row of state.entries) delete row.pending;
  const { book } = project(state);
  for (const e of book?.entries.values() ?? [])
    if (e.pending) {
      const pending: PendingEntry = {
          ...e,
          lines: book!.lines.get(e.id) ?? [],
        },
        row = state.entries.find((r) => r.id === e.id);
      if (row) row.pending = pending;
      else state.entries.push({ id: e.id, pending });
    }
  state.entries = state.entries.filter((r) => r.server || r.pending);
}
function financialKey(book: Book | null) {
  return book
    ? JSON.stringify([
        // The day is part of the books: at midnight every "today" figure and form changes.
        book.today,
        book.organization,
        [...book.accounts],
        [...book.people],
        [...book.items],
        [...book.bills],
        [...book.entries],
        [...book.lines],
      ])
    : "null";
}
const requestKey = (value: unknown): string =>
  JSON.stringify(value, (_k, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v).sort(([a], [b]) => a.localeCompare(b)),
        )
      : v,
  );
const same = (a: unknown, b: unknown) => requestKey(a) === requestKey(b);
export const contentOf = (e: { date: string; memo?: string | null; input: unknown }): EditBase => ({ date: e.date, memo: e.memo ?? "", input: e.input });
/** Puts the fields a person changed on top of the entry as it is now, leaving everything else as another
 *  device saved it. `form` is what the untouched form would have sent. `clash`: both changed the same field. */
export function rebaseEdit(base: EditBase, form: EditBase, mine: EditBase, now: EditBase): { draft: EditBase; clash: boolean } {
  let clash = false;
  const pick = <K extends keyof EditBase>(key: K): EditBase[K] => {
    if (same(mine[key], form[key])) return now[key];
    if (!same(now[key], base[key]) && !same(now[key], mine[key])) clash = true;
    return mine[key];
  };
  const draft = { date: pick("date"), memo: pick("memo"), input: pick("input") };
  return { draft, clash };
}
type Details = Record<string, unknown>;
const pick = (row: Details, keys: string[]): Details => Object.fromEntries(keys.map((k) => [k, row[k] ?? ""]));
/** The fields another device changed after this one read them, to something other than what is being saved. */
const clashes = (was: Details, mine: Details, now: Details) =>
  Object.keys(was).some((k) => !same(now[k] ?? "", was[k] ?? "") && !same(now[k] ?? "", mine[k] ?? ""));
const changedElsewhere = (name: unknown) => ({ code: "conflict", message: `${String(name)} was changed on another device`, retryable: false });
/** Puts a waiting change to a person or an item on top of the record as the server has it now. If both changed
 *  the same field the change stops for review and nothing is overwritten. True when it stopped. */
export function mergeDetails(item: OutboxItem | undefined, record: { version: number } | undefined): boolean {
  if (!item?.was || !record) return false;
  const row = record as unknown as Details & { version: number }, p = object(item.args.p);
  // Refused for a newer version that did not arrive: asking again would go round in circles.
  const stuck = item.error?.code === "conflict" && p.version === row.version;
  const stop = stuck || clashes(item.was, p, row);
  item.args.p = { ...p, version: row.version };
  delete item.retry_at;
  if (stop) {
    item.status = "rejected";
    item.error = changedElsewhere(row.name);
  } else {
    item.was = pick(row, Object.keys(item.was));
    item.status = "queued";
    delete item.error;
  }
  return stop;
}
/** The pending row a write just made. Missing means the write depends on something that was refused. */
function pendingRow(state: LocalState, id: string) {
  const row = state.entries.find((r) => r.id === id);
  if (!row) throw new AppError("review", "Something this entry needs was not saved. Open “not saved” and review it first");
  return row;
}
function reuseRows(previous: Book, next: Book) {
  const reuse = <T>(old: Map<string, T>, fresh: Map<string, T>) => {
    for (const [id, row] of fresh)
      if (JSON.stringify(row) === JSON.stringify(old.get(id)))
        fresh.set(id, old.get(id)!);
  };
  reuse(previous.accounts, next.accounts);
  reuse(previous.people, next.people);
  reuse(previous.items, next.items);
  reuse(previous.bills, next.bills);
  reuse(previous.entries, next.entries);
  reuse(previous.lines, next.lines);
}
export class BookStore extends Atom<Book | null> {
  private signature = "";
  private unsubscribe: () => void;
  private day: ReturnType<typeof setInterval>;
  constructor(
    readonly store: LocalStore,
    private kick: () => void = () => {},
    private online: () => boolean = () => navigator.onLine,
  ) {
    super(null);
    this.unsubscribe = store.subscribe(() => this.refresh());
    this.refresh();
    // The app can stay open overnight. Timers stop while a computer sleeps, so coming back to the tab checks too.
    this.day = setInterval(this.checkDay, 30000);
    if (typeof window !== "undefined") window.addEventListener("focus", this.checkDay);
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", this.checkDay);
  }
  private checkDay = () => {
    const book = this.getSnapshot();
    if (book && businessDay(book.organization.timezone) !== book.today) this.refresh();
  };
  /** The business date at this moment, moving the books to it first if the day has just changed. */
  today(): string {
    this.checkDay();
    return this.getSnapshot()?.today ?? "";
  }
  private refresh() {
    const next = project(this.store.getSnapshot()).book,
      signature = financialKey(next),
      old = this.getSnapshot();
    if (signature === this.signature) return;
    if (old && next) reuseRows(old, next);
    this.signature = signature;
    this.set(next);
  }
  /** The same books with nothing in them that the server has not confirmed. For paper and files other people get. */
  confirmed(): Book | null {
    const state = this.store.getSnapshot();
    return state.outbox.length ? project({ ...state, outbox: [] }).book : this.getSnapshot();
  }
  dispose() {
    this.unsubscribe();
    clearInterval(this.day);
    if (typeof window !== "undefined") window.removeEventListener("focus", this.checkDay);
    if (typeof document !== "undefined") document.removeEventListener("visibilitychange", this.checkDay);
  }
  async post(draft: Draft): Promise<string> {
    return this.entryWrite("post_entry", draft.id, draft);
  }
  async update(id: string, draft: Omit<Draft, "id" | "kind">): Promise<string> {
    return this.entryWrite("update_entry", id, draft);
  }
  /** Saves an edit made in a form that may have been open for a while. `opened` is the entry as the form got it,
   *  `form` what the untouched form would have sent. Only what the person changed is saved, on top of the entry as
   *  it is now. When both sides changed the same thing nothing is overwritten: the edit waits for review. */
  async saveEdit(id: string, draft: Omit<Draft, "id" | "kind">, opened: EditBase, form: EditBase = opened): Promise<"saved" | "merged" | "conflict"> {
    const edit = { opened, form, outcome: "saved" as "saved" | "merged" | "conflict" };
    await this.entryWrite("update_entry", id, draft, edit);
    return edit.outcome;
  }
  /** Deletes an entry the person is looking at, unless it has changed since they opened it. */
  async remove(id: string, opened?: EditBase): Promise<string> {
    const now = this.getSnapshot()?.entries.get(id);
    if (opened && now && !same(contentOf(now), opened)) throw new AppError("conflict", "This entry was changed on another device. Close it, check it again, then delete it");
    return this.entryWrite("delete_entry", id);
  }
  async restore(id: string): Promise<string> {
    return this.entryWrite("restore_entry", id);
  }
  async discardRejected(op_id: string): Promise<void> {
    await this.store.update(state => {
      const item = state.outbox.find(i => i.op_id === op_id);
      if (!item || item.status !== "rejected") throw new AppError("review", "This entry no longer needs review");
      state.outbox = state.outbox.filter(i => i.op_id !== op_id);
      // No server row or other operation is removed, including dependent drafts.
      for (const dependent of state.outbox) if (dependent.after_op_id === op_id) delete dependent.after_op_id;
      persistProjection(state);
    });
    this.kick();
  }
  async retryRejected(op_id: string, draft: Draft): Promise<string> {
    const request = crypto.randomUUID();
    await this.store.update(state => {
      const at = state.outbox.findIndex(i => i.op_id === op_id && i.status === "rejected");
      const old = state.outbox[at];
      if (!old || !["post_entry", "update_entry"].includes(old.fn)) throw new AppError("review", "This entry no longer needs review");
      const oldId = target(old)!, id = old.fn === "post_entry" ? request : oldId;
      const book = project(state).book;
      if (!book) throw new AppError("business", "Choose a business first");
      if (old.fn === "post_entry") book.post({ ...draft, id }); else book.update(id, draft);
      const version = state.entries.find(r => r.id === id)?.server?.edit_version;
      const p = { ...draft, id, input: inputToSql(draft.input), ...(old.fn === "post_entry" ? { device_id: state.meta.deviceId } : { op_id: request, version }) };
      state.outbox[at] = { op_id: request, fn: old.fn, args: { p_org: state.meta.orgId, p }, created_at: old.created_at, status: "queued", attempts: 0 };
      for (const item of state.outbox) if (item.after_op_id === op_id) {
        item.after_op_id = request; delete item.prepared;
        if (id !== oldId) { if (object(item.args.p).id === oldId) object(item.args.p).id = id; if (item.args.p_id === oldId) item.args.p_id = id; }
      }
      persistProjection(state);
      if (old.fn === "post_entry") pendingRow(state, id).post_request = requestKey(p);
    });
    this.kick();
    return request;
  }
  /** Sends a refused change again: a person, item, account, bill, setting, delete, restore or books closing.
   *  `fix` replaces the fields that were wrong. Work that waited for it goes out after it. */
  async retryChange(op_id: string, fix: Record<string, unknown> = {}): Promise<string> {
    const request = crypto.randomUUID();
    await this.store.update(state => {
      const at = state.outbox.findIndex(i => i.op_id === op_id && i.status === "rejected"), old = state.outbox[at];
      if (!old || ["post_entry", "update_entry"].includes(old.fn)) throw new AppError("review", "This change no longer needs review");
      if ((old.fn === "close_books" || old.fn === "reopen_books") && !this.online()) throw new AppError("offline", "Connect to close or reopen the books");
      const args = structuredClone(old.args);
      if (args.p) args.p = { ...object(args.p), ...fix, op_id: request };
      if ("p_op_id" in args) args.p_op_id = request;
      if (old.fn === "delete_entry") args.p_version = state.entries.find(r => r.id === target(old))?.server?.edit_version ?? args.p_version;
      // Saving mine over a newer change: the newer values have been seen, so only a change after this moment stops it again.
      const seen = old.was && (old.fn === "save_person" ? state.people : state.items).find(r => r.id === target(old));
      state.outbox[at] = { op_id: request, fn: old.fn, args, created_at: old.created_at, status: "queued", attempts: 0,
        ...(old.was ? { was: seen ? pick(seen as unknown as Details, Object.keys(old.was)) : old.was } : {}) };
      for (const item of state.outbox) if (item.after_op_id === op_id) { item.after_op_id = request; delete item.prepared; }
      persistProjection(state);
    });
    this.kick();
    return request;
  }
  /** A new person or item was refused because the name is taken: everything waiting for it moves to the one that
   *  already exists. An opening balance is not added to theirs by itself; it stays for review. */
  async useExisting(op_id: string, existing: string): Promise<void> {
    await this.store.update(state => {
      const refused = state.outbox.find(i => i.op_id === op_id && i.status === "rejected"), from = refused && target(refused);
      if (!refused || !from || !["save_person", "save_item"].includes(refused.fn)) throw new AppError("review", "This change no longer needs review");
      const rows: { id: string }[] = refused.fn === "save_person" ? state.people : state.items;
      if (!rows.some(r => r.id === existing) || existing === from) throw new AppError("review", "Choose one that already exists");
      const swap = (v: unknown): unknown => Array.isArray(v) ? v.map(swap) : v !== null && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x)])) : v === from ? existing : v;
      state.outbox = state.outbox.filter(i => i.op_id !== op_id);
      for (const item of state.outbox) {
        if (JSON.stringify(item.args) === JSON.stringify(swap(item.args))) continue;
        item.args = swap(item.args) as Record<string, unknown>;
        if (object(item.args.p).kind === "opening") { item.status = "rejected"; item.error = { code: "opening_exists", message: "This name already existed, so its opening balance was not added. Post it again only if it is missing from the books", retryable: false }; }
      }
      persistProjection(state);
    });
    this.kick();
  }
  /** Person and optional opening are committed together, in queue order. */
  async addPerson(p: { id: string; name: string; kind: Person["kind"]; phone: string; photo_path?: string | null }, opening?: Draft): Promise<void> {
    if (!p.name.trim()) throw new EngineError("name", "Enter a name");
    await this.addMaster("save_person", p, opening);
  }
  /** Item and optional opening stock (Dr Inventory, Cr Capital) are committed together, in queue order, offline too. */
  async addItem(p: { id: string; name: string; unit: string; sale_price: number; note?: string; income_account_id?: string }, opening?: Draft): Promise<void> {
    if (!p.name.trim()) throw new EngineError("name", "Enter an item name");
    if (opening && (opening.kind !== "opening" || object(opening.input).item_id !== p.id)) throw new EngineError("invalid", "Opening stock must be for this item");
    await this.addMaster("save_item", p, opening);
  }
  private async addMaster(fn: "save_person" | "save_item", p: { id: string }, opening?: Draft): Promise<void> {
    await this.store.update(state => {
      const rows: { id: string }[] = fn === "save_person" ? state.people : state.items;
      if (rows.some(r => r.id === p.id) || state.outbox.some(i => i.op_id === p.id)) return;
      state.outbox.push({ op_id: p.id, fn, args: { p_org: state.meta.orgId, p: { ...p, op_id: p.id } },
        created_at: nextCreatedAt(state.outbox), status: "queued", attempts: 0 });
      if (opening) {
        const book = project(state).book;
        if (!book) throw new AppError("business", "Choose a business first");
        book.post(opening);
        const args = { p_org: state.meta.orgId, p: { ...opening, device_id: state.meta.deviceId, input: inputToSql(opening.input) } };
        state.outbox.push({ op_id: opening.id, fn: "post_entry", args, created_at: nextCreatedAt(state.outbox), status: "queued", attempts: 0 });
      }
      persistProjection(state);
      if (opening) pendingRow(state, opening.id).post_request = requestKey(state.outbox.find(i => i.op_id === opening.id)!.args.p);
    });
    this.kick();
  }
  /** Saves a person or an item from a form that may have been open for a while. `opened` is the record as the form
   *  got it. Only what was changed here is sent. When another device changed the same field meanwhile, nothing is
   *  overwritten: the change waits for review, and its id comes back. */
  async saveDetails(fn: "save_person" | "save_item", id: string, opened: object, form: Details, archived?: boolean): Promise<string | null> {
    const before = opened as Details, changed = Object.keys(form).filter(k => !same(form[k] ?? "", before[k] ?? ""));
    if (!changed.length && archived === undefined) return null;
    const op_id = crypto.randomUUID(), mine = pick(form, changed);
    let stopped = false;
    await this.store.update(state => {
      const book = project(state).book;
      if (!book) throw new AppError("business", "Choose a business first");
      const now = (fn === "save_person" ? book.people : book.items).get(id) as unknown as Details | undefined;
      if (!now) throw new AppError("review", "This was not saved yet. Open “not saved” and review it first");
      stopped = clashes(pick(before, changed), mine, now);
      state.outbox.push({ op_id, fn, args: { p_org: state.meta.orgId, p: { id, ...mine, ...(archived === undefined ? {} : { archived }), op_id } },
        created_at: nextCreatedAt(state.outbox), status: stopped ? "rejected" : "queued", attempts: 0,
        was: pick(stopped ? before : now, changed), ...(stopped ? { error: changedElsewhere(now.name) } : {}) });
      persistProjection(state);
    });
    this.kick();
    return stopped ? op_id : null;
  }
  /** How a queued change ended, waiting a moment for the server: so a message never says "Archived" too early. */
  outcome(op_id: string, wait = 6000): Promise<"done" | "refused" | "waiting"> {
    const now = () => {
      const item = this.store.getSnapshot().outbox.find((i) => i.op_id === op_id);
      return !item ? "done" as const : item.status === "rejected" ? "refused" as const : null;
    };
    const first = now();
    if (first || !this.online()) return Promise.resolve(first ?? "waiting");
    return new Promise((resolve) => {
      const end = (value: "done" | "refused" | "waiting") => { clearTimeout(timer); stop(); resolve(value); };
      const timer = setTimeout(() => end("waiting"), wait), stop = this.store.subscribe(() => { const value = now(); if (value) end(value); });
    });
  }
  private async entryWrite(
    fn: WriteFunction,
    id: string,
    draft?: Draft | Omit<Draft, "id" | "kind">,
    edit?: { opened: EditBase; form: EditBase; outcome: "saved" | "merged" | "conflict" },
  ): Promise<string> {
    const op_id = fn === "post_entry" ? id : crypto.randomUUID();
    await this.store.update((state) => {
      const postRequest =
        fn === "post_entry"
          ? requestKey({
              ...draft,
              id,
              device_id: state.meta.deviceId,
              input: inputToSql(draft!.input),
            })
          : undefined;
      if (postRequest) {
        const prior = state.outbox.find((i) => i.op_id === op_id);
        const first = prior
          ? requestKey(prior.args.p)
          : state.entries.find((r) => r.id === id)?.post_request;
        if (first) {
          if (first !== postRequest)
            throw new EngineError(
              "idempotency",
              "This request was already used",
            );
          return;
        }
      }
      const book = project(state).book;
      if (!book) throw new AppError("business", "Choose a business first");
      if (fn !== "post_entry" && state.outbox.some((i) => i.status === "rejected" && target(i) === id))
        throw new AppError("review", "A change to this entry was not saved. Open “not saved” and review it first");
      const created_at = nextCreatedAt(state.outbox),
        before = book.entries.get(id);
      let clash = false;
      if (edit && before && !before.deleted_at) {
        const now = contentOf(before), rebased = rebaseEdit(edit.opened, edit.form, contentOf(draft!), now);
        ({ clash } = rebased);
        draft = { ...draft!, ...rebased.draft };
        edit.outcome = clash ? "conflict" : same(now, edit.opened) ? "saved" : "merged";
      }
      if (fn === "post_entry") book.post({ ...(draft as Draft), created_at: draft?.created_at ?? created_at });
      else if (fn === "update_entry") { if (!clash) book.update(id, draft!); }
      else if (fn === "delete_entry") book.remove(id);
      else book.restore(id);
      if (state.outbox.some((i) => i.op_id === op_id)) return;
      const parent = ordered(state.outbox)
        .filter((i) => target(i) === id && i.status !== "rejected")
        .at(-1);
      const editVersion = state.entries.find((r) => r.id === id)?.server
        ?.edit_version;
      let args: Record<string, unknown>;
      if (fn === "delete_entry")
        args = {
          p_org: state.meta.orgId,
          p_id: id,
          p_version: editVersion ?? before?.edit_version,
          p_op_id: op_id,
        };
      else if (fn === "restore_entry")
        args = { p_org: state.meta.orgId, p_id: id, p_op_id: op_id };
      else
        args = {
          p_org: state.meta.orgId,
          p: {
            ...draft,
            id,
            ...(fn === "post_entry"
              ? { device_id: state.meta.deviceId }
              : {
                  op_id,
                  version: editVersion ?? before?.edit_version,
                  memo: draft?.memo ?? "",
                }),
            input: inputToSql(draft!.input),
          },
        };
      state.outbox.push({
        op_id,
        fn,
        args,
        created_at,
        // Both sides changed the same thing: nothing is overwritten and the edit waits for review.
        status: clash ? "rejected" : "queued",
        attempts: 0,
        ...(clash ? { error: { code: "conflict", message: "Changed on another device", retryable: false } } : parent ? { after_op_id: parent.op_id } : {}),
        ...(edit ? { base: contentOf(before ?? edit.opened) } : {}),
      });
      persistProjection(state);
      if (postRequest)
        pendingRow(state, id).post_request = postRequest;
    });
    this.kick();
    return op_id;
  }
  async write(
    fn: Exclude<
      WriteFunction,
      "post_entry" | "update_entry" | "delete_entry" | "restore_entry"
    >,
    p: Record<string, unknown> = {},
  ): Promise<string> {
    if ((fn === "close_books" || fn === "reopen_books") && !this.online())
      throw new AppError("offline", "Connect to close or reopen the books");
    const op_id = crypto.randomUUID();
    await this.store.update((state) => {
      const args =
        fn === "close_books"
          ? { p_org: state.meta.orgId, p_through: p.through, p_op_id: op_id }
          : fn === "reopen_books"
            ? { p_org: state.meta.orgId, p_op_id: op_id }
            : fn === "save_profile"
              ? { p: { ...p, op_id } }
              : { p_org: state.meta.orgId, p: { ...p, op_id } };
      state.outbox.push({
        op_id,
        fn,
        args,
        created_at: nextCreatedAt(state.outbox),
        status: "queued",
        attempts: 0,
      });
      persistProjection(state);
    });
    this.kick();
    return op_id;
  }
}

import { Book } from "../engine/book";
import type { Account, Bill, Draft, Entry, Item, Line, Organization, Person } from "../engine/types";
import { safe } from "../engine/math";
import { inputFromSql, object } from "../engine/validation";
import { parseQty } from "../lib/qty";
import { heldItems, ordered, refused, target } from "./outbox";
import { AppError } from "./supabase";
import type { LocalState, OutboxItem, PendingEntry, ServerEntry } from "./types";

export function serverEntry(row: ServerEntry): Entry {
  safe(row.amount);
  if (row.no === null || !Number.isSafeInteger(row.no) || row.no <= 0)
    throw new AppError("sync_data", "The server returned an invalid entry number");
  return { ...row, pending: false, input: inputFromSql(row.input) };
}
export const upsert = <T extends { id: string }>(rows: T[], row: T) => {
  const at = rows.findIndex(r => r.id === row.id);
  if (at < 0) rows.push(row);
  else rows[at] = row;
};
/** Puts a waiting change to a person, account, item, bill or the business on top of the saved record. */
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
    p.archived === true ? item.created_at : p.archived === false ? null : (old?.archived_at ?? null);
  if (item.fn === "save_person") {
    const old = state.people.find(r => r.id === id);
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
    const old = state.accounts.find(r => r.id === id),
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
      normal: old?.role === "drawings" || type === "asset" || type === "expense" ? "dr" : "cr",
      name: String(p.name ?? old?.name ?? "").trim(),
      archived_at: archived(old),
    } as Account);
  } else if (item.fn === "save_item") {
    const old = state.items.find(r => r.id === id);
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
    const old = state.bills.find(r => r.id === id);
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
export const businessDay = (timeZone: string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

type Records = Pick<LocalState, "organizations" | "accounts" | "people" | "items" | "bills">;
const recordTables = ["organizations", "accounts", "people", "items", "bills"] as const;
export interface Projection {
  book: Book | null;
  held: Set<string>;
  unapplied: Set<string>;
}
/** Books already worked out for a device's rows, kept while the app is open and never saved. Everything in it is
 *  checked against the rows themselves before it is used, so it can save time but not change a figure. */
interface Memo {
  server?: { rows: Map<string, ServerEntry>; book: Book };
  last?: { base: Book; records: Records; steps: string[]; book: Book; unapplied: Set<string> };
}
const memos = new WeakMap<LocalState, Memo>();
/** Lets a new state of the same device use the books already worked out for the one before it. */
export function carry(from: LocalState, to: LocalState): LocalState {
  const memo = memos.get(from) ?? {};
  memos.set(from, memo);
  memos.set(to, memo);
  return to;
}
const rowOf = (row: ServerEntry): { entry: Entry; lines: Line[] } => ({
  entry: serverEntry(row),
  lines: row.lines.map(l => ({ ...l, qtyMilli: l.qty === null ? null : parseQty(String(l.qty)) })),
});
/** More changed entries than this at once are quicker to read as new books. */
const MANY = 1000;
/** The books as the server has them. When a few entries changed, only those are put into the books already here. */
function serverBook(
  state: LocalState,
  memo: Memo | undefined,
  options: { now: () => string; today: string },
): Book {
  const known = memo?.server,
    rows = new Map<string, ServerEntry>(),
    changed: ServerEntry[] = [];
  let whole = !known;
  for (const { id, server } of state.entries) {
    if (!server) continue;
    rows.set(id, server);
    if (known?.rows.get(id) !== server) changed.push(server);
    // An entry that came without lines is worked out from the records, which only new books do.
    if (!server.deleted_at && !server.lines.length) whole = true;
  }
  if (!whole && known) {
    const gone = [...known.rows.keys()].filter(id => !rows.has(id));
    if (!changed.length && !gone.length) return known.book;
    if (changed.length + gone.length <= MANY) {
      const book = known.book.fork();
      book.load(changed.map(rowOf), gone);
      memo!.server = { rows, book };
      return book;
    }
  }
  const all = [...rows.values()].map(rowOf);
  const book = new Book(
    {
      organization: state.organizations[0]!,
      accounts: state.accounts,
      people: state.people,
      items: state.items,
      bills: state.bills ?? [],
      entries: all.map(r => r.entry),
      lines: all.flatMap(r => r.lines),
    },
    options,
  );
  if (memo) memo.server = { rows, book };
  return book;
}
const sameRecords = (a: Records, b: Records) =>
  recordTables.every(
    t => a[t] === b[t] || (a[t].length === b[t].length && a[t].every((row, i) => row === b[t][i])),
  );
/** The books as this device shows them: what the server has, with the waiting work on top in its order. The book
 *  that comes back is shared, so work on a `fork()` of it. */
export function project(source: LocalState): Projection {
  const held = heldItems(source.outbox, source, refused),
    organization = source.organizations[0];
  if (!organization) return { book: null, held, unapplied: new Set() };
  const memo = memos.get(source),
    today = businessDay(organization.timezone);
  let now = organization.updated_at;
  const options = { now: () => now, today };
  const queue = ordered(source.outbox).filter(i => !refused(i) && !held.has(i.op_id));
  const steps = queue.map(i => JSON.stringify([i.op_id, i.fn, i.args, i.created_at]));
  const saved: Records = {
    organizations: source.organizations,
    accounts: source.accounts,
    people: source.people,
    items: source.items,
    bills: source.bills ?? [],
  };
  const base = serverBook(source, memo, options),
    last = memo?.last;
  // Work added at the end goes on top of the books already worked out. A change to a record can alter what came
  // before it, so then the waiting work is applied from the start.
  const goesOn =
    !!last &&
    last.base === base &&
    last.book.today === today &&
    last.steps.length <= steps.length &&
    last.steps.every((step, i) => step === steps[i]) &&
    sameRecords(last.records, saved) &&
    queue.slice(last.steps.length).every(i => i.fn.endsWith("_entry"));
  if (goesOn && last.steps.length === steps.length)
    return { book: last.book, held, unapplied: last.unapplied };
  let book: Book;
  if (goesOn) book = last.book.fork({}, options);
  else {
    // Records replay in queue order on copies of the lists; the saved rows stay as the server has them.
    const state: LocalState = {
      ...source,
      organizations: [...saved.organizations],
      accounts: [...saved.accounts],
      people: [...saved.people],
      items: [...saved.items],
      bills: [...saved.bills],
    };
    for (const item of queue) pendingMaster(state, item);
    book = base.fork(
      {
        organization: state.organizations[0]!,
        accounts: state.accounts,
        people: state.people,
        items: state.items,
        bills: state.bills,
      },
      options,
    );
  }
  const unapplied = new Set(goesOn ? last.unapplied : []);
  for (const item of queue.slice(goesOn ? last.steps.length : 0)) {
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
        book.update(id, { date: p.date as string, memo: p.memo as string, input: inputFromSql(p.input) });
      else if (item.fn === "delete_entry") book.remove(id);
      else if (item.fn === "restore_entry") book.restore(id);
    } catch {
      unapplied.add(item.op_id);
    } // Keep the complete draft for the server/review.
  }
  if (memo) memo.last = { base, records: saved, steps, book, unapplied };
  return { book, held, unapplied };
}
/** Notes on each entry's row what this device shows for it while the server has not confirmed it. */
export function persistProjection(state: LocalState) {
  const { book } = project(state),
    pending = new Map<string, PendingEntry>();
  for (const e of book?.entries.values() ?? [])
    if (e.pending) pending.set(e.id, { ...e, lines: book!.lines.get(e.id) ?? [] });
  state.entries = state.entries.flatMap(row => {
    const next = pending.get(row.id);
    pending.delete(row.id);
    if (next) return [{ ...row, pending: next }];
    if (!row.server) return [];
    if (!row.pending) return [row];
    const { pending: _done, ...rest } = row;
    return [rest];
  });
  for (const [id, row] of pending) state.entries.push({ id, pending: row });
}

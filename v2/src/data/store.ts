import { openDB, deleteDB, type IDBPDatabase } from "idb";
import { Atom } from "./observable";
import { carry } from "./projection";
import type { LocalState } from "./types";
import { AppError } from "./supabase";
import { deleteDrafts } from "./drafts-key";
const connections = new Map<string, Set<() => void>>();
export interface LocalStore {
  readonly name: string;
  getSnapshot(): LocalState;
  subscribe(listener: () => void): () => void;
  update(change: (state: LocalState) => void): Promise<void>;
  reload(): Promise<void>;
  close(): void;
}
const tables = ["organizations", "accounts", "people", "items", "entries", "outbox", "bills"] as const;
type Table = (typeof tables)[number];
type Row = LocalState[Table][number];
const keyOf = (row: Row) => ("op_id" in row ? row.op_id : row.id);
const json = (value: unknown) => JSON.stringify(value);
/** What one save changed: the rows to write and the ids to remove, by table. */
type Changes = Partial<Record<Table, { put: Row[]; gone: string[] }>>;
/** One committed save, as told to the other tabs. A tab of an older version ignores it and reads everything again. */
interface Told {
  revision: number;
  base: number;
  meta: LocalState["meta"];
  changes: Changes;
}

/** The state a change works on. Saved rows are shared and never edited in place: a change puts a new row where the
 *  old one was. Waiting work and the position are small, so they are copies that may be edited. */
const draftOf = (s: LocalState): LocalState =>
  carry(s, {
    meta: structuredClone(s.meta),
    organizations: [...s.organizations],
    accounts: [...s.accounts],
    people: [...s.people],
    items: [...s.items],
    bills: [...s.bills],
    entries: [...s.entries],
    outbox: structuredClone(s.outbox),
  });
/** Rows in the order the device reads them back, so a list looks the same before and after a restart. Waiting work
 *  keeps the order it was added in; its times decide the order it goes out. */
const inOrder = (table: Table, rows: Row[]) =>
  table === "outbox" ? rows : rows.sort((a, b) => (keyOf(a) < keyOf(b) ? -1 : 1));
/** Compares a changed state with the one before it. Untouched rows and lists stay the same objects. */
function compareStates(
  before: LocalState,
  draft: LocalState,
): { state: LocalState; changes: Changes; changed: boolean } {
  const changes: Changes = {},
    state = carry(before, { ...draft });
  for (const table of tables) {
    const was = new Map((before[table] as Row[]).map(row => [keyOf(row), row])),
      put: Row[] = [];
    const rows = (draft[table] as Row[]).map(row => {
      const key = keyOf(row),
        old = was.get(key);
      was.delete(key);
      if (old && (row === old || json(row) === json(old))) return old;
      // Waiting work can still point at a form's own values, so it is copied.
      const kept = Object.freeze(table === "outbox" ? structuredClone(row) : row);
      put.push(kept);
      return kept;
    });
    if (put.length || was.size) changes[table] = { put, gone: [...was.keys()] };
    (state as unknown as Record<Table, Row[]>)[table] =
      put.length || was.size ? inOrder(table, rows) : before[table];
  }
  return {
    state,
    changes,
    changed: Object.keys(changes).length > 0 || json(draft.meta) !== json(before.meta),
  };
}
/** Another tab's save on top of what this tab has. */
function applyTold(before: LocalState, told: Told): LocalState {
  const state = carry(before, { ...before, meta: told.meta });
  for (const table of tables) {
    const change = told.changes[table];
    if (!change) continue;
    const put = new Map(change.put.map(row => [keyOf(row), Object.freeze(row)])),
      gone = new Set(change.gone);
    const rows = (before[table] as Row[]).flatMap(row => {
      const key = keyOf(row),
        next = put.get(key);
      put.delete(key);
      return next ? [next] : gone.has(key) ? [] : [row];
    });
    (state as unknown as Record<Table, Row[]>)[table] = inOrder(table, [...rows, ...put.values()]);
  }
  return state;
}
export async function openLocalStore(
  userId: string,
  orgId: string,
  namespace = "shop-pro-v2",
): Promise<LocalStore> {
  if (!userId || !orgId) throw new Error("Choose a user and business");
  const name = `${namespace}:${encodeURIComponent(userId)}:${encodeURIComponent(orgId)}`;
  // Version 2 adds monthly bills; an older device keeps everything and gains the empty store.
  const db = await openDB(name, 2, {
    blocking() {
      close();
    },
    upgrade(db) {
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta");
      for (const table of tables)
        if (!db.objectStoreNames.contains(table))
          db.createObjectStore(table, {
            keyPath: table === "outbox" ? "op_id" : "id",
          });
    },
  });
  const initial = {
    userId,
    orgId,
    deviceId: crypto.randomUUID(),
    cursor: 0,
    revision: 0,
    acknowledgements: {},
  };
  const init = db.transaction("meta", "readwrite");
  if (!(await init.store.get("state"))) await init.store.put(initial, "state");
  await init.done;
  const read = async (tx: ReturnType<IDBPDatabase["transaction"]>): Promise<LocalState> => {
    const [meta, ...rows] = await Promise.all([
      tx.objectStore("meta").get("state"),
      ...tables.map(t => tx.objectStore(t).getAll()),
    ]);
    if (meta.userId !== userId || meta.orgId !== orgId) throw new Error("Local business identity differs");
    for (const table of rows) for (const row of table) Object.freeze(row);
    return {
      meta,
      organizations: rows[0]!,
      accounts: rows[1]!,
      people: rows[2]!,
      items: rows[3]!,
      entries: rows[4]!,
      outbox: rows[5]!,
      bills: rows[6] ?? [],
    } as LocalState;
  };
  const atom = new Atom(await read(db.transaction(["meta", ...tables])));
  let closed = false;
  const channel = typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel(name);
  const reload = async () => {
    if (closed) return;
    const saved = await db.get("meta", "state");
    if (closed || saved.revision <= atom.getSnapshot().meta.revision) return;
    const state = await read(db.transaction(["meta", ...tables]));
    if (!closed && state.meta.revision > atom.getSnapshot().meta.revision) atom.set(again(state));
  };
  /** Everything read again after another tab's save. Rows that did not change stay the same objects. */
  const again = (state: LocalState) => {
    const { state: kept } = compareStates(atom.getSnapshot(), state);
    return carry(kept, { ...kept, meta: state.meta });
  };
  if (channel)
    channel.onmessage = ({ data }: MessageEvent<Told | number>) => {
      const now = atom.getSnapshot();
      if (!closed && typeof data === "object" && data.base === now.meta.revision)
        atom.set(applyTold(now, data));
      else void reload();
    };
  const close = () => {
    closed = true;
    channel?.close();
    db.close();
    connections.get(name)?.delete(close);
  };
  if (!connections.has(name)) connections.set(name, new Set());
  connections.get(name)!.add(close);
  return {
    name,
    getSnapshot: atom.getSnapshot,
    subscribe: atom.subscribe,
    reload,
    async update(change) {
      if (closed) throw new Error("Local store is closed");
      const tx = db.transaction(["meta", ...tables], "readwrite");
      try {
        // Another tab may have saved since: its revision differs, and only then is everything read again.
        const saved = await tx.objectStore("meta").get("state");
        const before =
          saved.revision === atom.getSnapshot().meta.revision ? atom.getSnapshot() : again(await read(tx));
        const draft = draftOf(before);
        change(draft);
        const { state, changes, changed } = compareStates(before, draft);
        // A write that fails ends the whole transaction, and `tx.done` below reports it.
        const write = (request: Promise<unknown>) => void request.catch(() => {});
        if (changed) {
          state.meta.revision++;
          write(tx.objectStore("meta").put(state.meta, "state"));
          for (const table of tables) {
            for (const key of changes[table]?.gone ?? []) write(tx.objectStore(table).delete(key));
            for (const row of changes[table]?.put ?? []) write(tx.objectStore(table).put(row));
          }
        }
        await tx.done;
        if (!closed) atom.set(changed ? state : before);
        if (changed)
          channel?.postMessage({
            revision: state.meta.revision,
            base: before.meta.revision,
            meta: state.meta,
            changes,
          } satisfies Told);
      } catch (error) {
        try {
          tx.abort();
        } catch {
          /* A failed transaction is already aborted. */
        }
        await tx.done.catch(() => {});
        throw error;
      }
    },
    close,
  };
}

async function userDatabases(userId: string) {
  const prefix = `shop-pro-v2:${encodeURIComponent(userId)}:`;
  const names =
    typeof indexedDB.databases === "function"
      ? (await indexedDB.databases()).flatMap(d => (d.name ? [d.name] : []))
      : [...connections.keys()];
  return names.filter(name => name.startsWith(prefix));
}
export async function pendingLocalWork(userId: string) {
  let count = 0;
  for (const name of await userDatabases(userId)) {
    const db = await openDB(name);
    try {
      count += await db.count("outbox");
    } finally {
      db.close();
    }
  }
  return count;
}
export async function deleteLocalStores(userId: string) {
  if (await pendingLocalWork(userId))
    throw new AppError("pending", "Connect to the internet to send your entries first");
  for (const name of await userDatabases(userId)) {
    for (const close of [...(connections.get(name) ?? [])]) close();
    await deleteDB(name, {
      blocked() {
        /* Other open tabs receive versionchange and close. */
      },
    });
    connections.delete(name);
  }
  deleteDrafts(userId);
}

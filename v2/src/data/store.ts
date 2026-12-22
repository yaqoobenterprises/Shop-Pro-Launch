import { openDB, deleteDB, type IDBPDatabase } from "idb";
import { Atom } from "./observable";
import type { LocalState } from "./types";
import { AppError } from "./supabase";
const connections = new Map<string, Set<() => void>>();
export interface LocalStore {
  readonly name: string;
  getSnapshot(): LocalState;
  subscribe(listener: () => void): () => void;
  update(change: (state: LocalState) => void): Promise<void>;
  reload(): Promise<void>;
  close(): void;
}
const tables = [
  "organizations",
  "accounts",
  "people",
  "items",
  "entries",
  "outbox",
  "bills",
] as const;
export async function openLocalStore(
  userId: string,
  orgId: string,
  namespace = "shop-pro-v2",
): Promise<LocalStore> {
  if (!userId || !orgId) throw new Error("Choose a user and business");
  const name = `${namespace}:${encodeURIComponent(userId)}:${encodeURIComponent(orgId)}`;
  // Version 2 adds monthly bills; an older device keeps everything and gains the empty store.
  const db = await openDB(name, 2, {
    blocking() { close(); },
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
  const read = async (
    tx: ReturnType<IDBPDatabase["transaction"]>,
  ): Promise<LocalState> => {
    const [meta, ...rows] = await Promise.all([
      tx.objectStore("meta").get("state"),
      ...tables.map((t) => tx.objectStore(t).getAll()),
    ]);
    if (meta.userId !== userId || meta.orgId !== orgId)
      throw new Error("Local business identity differs");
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
  const channel =
    typeof BroadcastChannel === "undefined"
      ? undefined
      : new BroadcastChannel(name);
  const reload = async () => {
    if (closed) return;
    const state = await read(db.transaction(["meta", ...tables]));
    if (!closed && state.meta.revision > atom.getSnapshot().meta.revision)
      atom.set(state);
  };
  if (channel)
    channel.onmessage = () => {
      void reload();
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
        const state = await read(tx);
        change(state);
        state.meta.revision++;
        await tx.objectStore("meta").put(state.meta, "state");
        for (const table of tables) {
          await tx.objectStore(table).clear();
          for (const row of state[table]) await tx.objectStore(table).put(row);
        }
        await tx.done;
        if (!closed) atom.set(state);
        channel?.postMessage(state.meta.revision);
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
  const names = typeof indexedDB.databases === "function"
    ? (await indexedDB.databases()).flatMap(d => d.name ? [d.name] : [])
    : [...connections.keys()];
  return names.filter(name => name.startsWith(prefix));
}
export async function pendingLocalWork(userId: string) {
  let count = 0;
  for (const name of await userDatabases(userId)) {
    const db = await openDB(name);
    try { count += await db.count("outbox"); } finally { db.close(); }
  }
  return count;
}
export async function deleteLocalStores(userId: string) {
  if (await pendingLocalWork(userId))
    throw new AppError("pending", "Connect to the internet to send your entries first");
  for (const name of await userDatabases(userId)) {
    for (const close of [...(connections.get(name) ?? [])]) close();
    await deleteDB(name, { blocked() { /* Other open tabs receive versionchange and close. */ } });
    connections.delete(name);
  }
}

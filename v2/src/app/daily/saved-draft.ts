import { useEffect, useMemo, useRef } from "react";
import { useBook, useWorkspace } from "../../data/hooks";
import { draftsKey } from "../../data/drafts-key";
import type { LocalStore } from "../../data/store";
import type { Book } from "../../engine/book";
import type { EntryKind } from "../../engine/types";
import { followToday, freshDraft, personKinds, quickKinds, type FormDraft } from "./draft";

/** An entry form that was left before posting: one per entry type, kept on this device for this person and business. */
interface Kept {
  q: FormDraft;
  today: string;
  at: number;
}
type AllKept = Partial<Record<EntryKind, Kept>>;
/** After a week nobody remembers what a half-typed entry was about. */
const WEEK = 7 * 24 * 60 * 60 * 1000;
/** Something was typed or chosen that a fresh form does not have. */
export const unfinished = (q: FormDraft) =>
  !!(
    q.amount.trim() ||
    q.memo.trim() ||
    q.person ||
    q.rows.some(r => r.item || r.qty.trim() || r.price.trim())
  );

export function draftsOf(store: Pick<LocalStore, "getSnapshot"> | null, now: () => number = Date.now) {
  const meta = store?.getSnapshot().meta,
    key = meta ? draftsKey(meta.userId, meta.orgId) : "";
  const read = (): AllKept => {
    try {
      const all: unknown = JSON.parse(localStorage.getItem(key) ?? "{}");
      return all && typeof all === "object" ? (all as AllKept) : {};
    } catch {
      return {};
    }
  };
  const write = (all: AllKept) => {
    if (!key) return;
    // A full or blocked storage only means the form is not kept.
    try {
      if (Object.keys(all).length) localStorage.setItem(key, JSON.stringify(all));
      else localStorage.removeItem(key);
    } catch {
      /* not kept */
    }
  };
  const clear = (...kinds: EntryKind[]) => {
    const all = read();
    if (!kinds.some(k => all[k])) return;
    for (const k of kinds) delete all[k];
    write(all);
  };
  /** Already saved: the app stopped after the entry was kept and before the form was cleared. */
  const saved = (id: string) =>
    !!store?.getSnapshot().entries.some(e => e.id === id) ||
    !!store?.getSnapshot().outbox.some(i => i.op_id === id);
  const usable = (k: Kept | undefined): k is Kept => !!k?.q && now() - k.at < WEEK && !saved(k.q.id);
  return {
    clear,
    keep(q: FormDraft, today: string) {
      write({ ...read(), [q.kind]: { q, today, at: now() } });
    },
    /** The type of the form left most recently. */
    latest(): EntryKind | null {
      const all = Object.entries(read())
        .filter(([kind, k]) => quickKinds.includes(kind as EntryKind) && usable(k))
        .sort(([, a], [, b]) => b!.at - a!.at);
      return (all[0]?.[0] as EntryKind | undefined) ?? null;
    },
    /** The form as it was left, checked against the books as they are now. It gets a request id of its own, so the
     *  same draft open in two tabs can never be taken for one entry. */
    restore(book: Book, kind: EntryKind): FormDraft | null {
      const kept = read()[kind];
      if (!kept) return null;
      if (!usable(kept)) {
        clear(kind);
        return null;
      }
      try {
        const old = kept.q,
          fresh = freshDraft(book, kind),
          q = { ...fresh, ...old, id: fresh.id, created_at: fresh.created_at, kind };
        const account = (id: string) => {
          const a = book.accounts.get(id);
          return !!a && !a.archived_at;
        };
        if (q.method !== "credit" && !account(q.account))
          Object.assign(q, { method: fresh.method, account: fresh.account });
        if (!account(q.category)) q.category = fresh.category;
        if (!account(q.to)) q.to = fresh.to;
        const person = book.people.get(q.person);
        if (!person || person.archived_at || person.kind !== personKinds[kind]) q.person = "";
        q.rows = old.rows.map(r => ({
          ...r,
          key: crypto.randomUUID(),
          item: book.items.get(r.item)?.archived_at === null ? r.item : "",
        }));
        const dated = followToday(q, kept.today, book.today);
        return unfinished(dated) ? dated : null;
      } catch {
        clear(kind);
        return null;
      }
    },
  };
}
/** Keeps the form while it is being filled. A form a link filled in (`linked`) is not kept: its link brings it back. */
export function useSavedDraft(q: FormDraft, linked: boolean) {
  const { store } = useWorkspace(),
    today = useBook(b => b?.today ?? ""),
    drafts = useMemo(() => draftsOf(store), [store]),
    moved = useRef(new Set<EntryKind>());
  useEffect(() => {
    if (linked || q.sale || q.bill) return;
    if (unfinished(q)) drafts.keep(q, today);
    else drafts.clear(q.kind);
  }, [q, linked, today, drafts]);
  return useMemo(
    () => ({
      ...drafts,
      /** The amount and note go along to another type. What stays behind (a person, items) can be gone back to, until this is posted. */
      move(from: FormDraft) {
        if (!from.person && !from.rows.some(r => r.item)) drafts.clear(from.kind);
        else if (from.amount || from.memo) moved.current.add(from.kind);
      },
      posted(kind: EntryKind) {
        drafts.clear(kind, ...moved.current);
        moved.current.clear();
      },
    }),
    [drafts],
  );
}

import { inputToSql, object } from "../engine/validation";
import {
  applyPage,
  baseFor,
  contentOf,
  mergeDetails,
  persistProjection,
  rebaseEdit,
  same,
  saveServerEntry,
  sentContent,
  serverEntry,
} from "./book-store";
import { aside, blockedBy, heldItems, inReview, mayFollow, ordered, refused, target } from "./outbox";
import { appError, AppError } from "./supabase";
import { Status } from "./status";
import type { LocalStore } from "./store";
import type { EditBase, LocalState, OutboxItem, PullPage, ServerEntry, Transport } from "./types";

const tails = new Map<string, Promise<void>>();
/** After this many answers that the server could not finish a save, it makes way for the rest: it is set aside. With the pauses between them that is about a minute, longer than a slow moment or another device's long save. */
export const TRIES = 5;
/** A save that was set aside is tried again after this long, behind all other work, and whenever the app opens. Each
 *  try can hold the shop's other saves for as long as the server tries, so it is not done more often. */
export const LATER = 10 * 60_000;
const backoff = [1000, 2000, 5000, 10000, 30000];
/** After this many saves in a row the app reads back what else they changed. At the end of the queue it always does. */
const READ_BACK = 25;
async function exclusive(name: string, action: () => Promise<void>) {
  if (typeof navigator !== "undefined" && navigator.locks) return navigator.locks.request(name, action);
  const previous = tails.get(name) ?? Promise.resolve(),
    next = previous.catch(() => {}).then(action);
  tails.set(name, next);
  try {
    await next;
  } finally {
    if (tails.get(name) === next) tails.delete(name);
  }
}
export interface SyncOptions {
  online?: () => boolean;
  visible?: () => boolean;
  now?: () => number;
  ready?: () => Promise<boolean>;
  events?: EventTarget;
}
/** Refusals that other work of this device cannot change. */
const final = new Set([
  "conflict",
  "idempotency",
  "duplicate_id",
  "forbidden",
  "mfa",
  "request",
  "date_locked",
  "date_future",
]);
/** An expired or missing sign-in is not the entry's fault: keep it queued. The next run refreshes the
 *  session first (options.ready), and pauses if the person has to sign in again. Never mark it "not saved". */
const authCodes = new Set(["auth", "PGRST301", "PGRST302", "PGRST303"]);
function transient(e: AppError): AppError {
  if (e.retryable || !(authCodes.has(e.code) || /jwt|token (is )?expired|not authenticated/i.test(e.message)))
    return e;
  return new AppError("auth", "Your sign-in is being renewed. Entries will sync after it.", true);
}
/** Puts a waiting edit on top of the entry as the server has it now. Fields only another device changed are
 *  taken from the server. If both changed the same field the edit stops for review and nothing is overwritten. */
function mergeEdit(item: OutboxItem | undefined, row: ServerEntry | null | undefined): boolean {
  if (!item?.base || item.fn !== "update_entry" || !row || row.deleted_at) return false;
  const p = object(item.args.p),
    mine = sentContent(item),
    now = contentOf(serverEntry(row)),
    base = baseFor(mine, now, item.tried ?? [], item.base);
  const { draft, clash } = rebaseEdit(base, base, mine, now);
  item.args.p = {
    ...p,
    date: draft.date,
    memo: draft.memo,
    input: inputToSql(draft.input),
    version: row.edit_version,
  };
  item.base = now;
  // What was taken from the server is no longer this device's own work.
  const taken = (sent: EditBase, key: keyof EditBase) => (same(draft[key], mine[key]) ? sent : now)[key];
  item.tried = item.tried?.map(t => ({
    date: taken(t, "date") as string,
    memo: taken(t, "memo") as string,
    input: taken(t, "input"),
  }));
  delete item.retry_at;
  if (clash) {
    item.status = "rejected";
    item.error = { code: "conflict", message: "Changed on another device", retryable: false };
  } else {
    item.status = "queued";
    delete item.error;
  }
  return clash;
}
/** Moves a save the server cannot finish out of the way, with everything in it kept. It stays in the books, marked as
 *  not saved yet, until a later try works or the person decides about it. A new entry that
 *  turns out to be on the server already is simply done, unless the person changed it after that try. */
function setAside(state: LocalState, op_id: string, now: number) {
  const item = state.outbox.find(i => i.op_id === op_id);
  if (!item) return;
  const row = item.fn === "post_entry" && state.entries.find(r => r.id === target(item))?.server;
  if (row && (!item.tried || same(sentContent(item), contentOf(serverEntry(row))))) {
    state.outbox = state.outbox.filter(i => i !== item);
    // A new entry always starts at edit version 1. Work queued after it builds on that.
    if (state.outbox.some(i => i.after_op_id === op_id)) state.meta.acknowledgements[op_id] = 1;
  } else {
    item.status = "rejected";
    item.error = { code: "server", message: "The server could not finish this. Try again", retryable: false };
    if (aside(item)) {
      item.error.message =
        "The server could not save this yet. It is safe on this device and counted here. The app keeps trying by itself";
      item.retry_at = now + LATER;
    }
  }
  persistProjection(state);
}
const detailRow = (state: LocalState, item: OutboxItem | undefined) =>
  item?.fn === "save_person"
    ? state.people.find(r => r.id === target(item))
    : item?.fn === "save_item"
      ? state.items.find(r => r.id === target(item))
      : undefined;
export class Sync {
  readonly status = new Status();
  private online: () => boolean;
  private visible: () => boolean;
  private now: () => number;
  private active = true;
  private generation = 0;
  private controller = new AbortController();
  private running?: Promise<void>;
  private again = false;
  private busy = false;
  private unavailable = false;
  /** The server has answered at least once since the books opened. */
  private reached = false;
  private retry?: ReturnType<typeof setTimeout>;
  private readFailures = 0;
  private resumeAt = 0;
  private interval?: ReturnType<typeof setInterval>;
  private events?: EventTarget;
  private unsubscribe: () => void;
  /** Set until the first run after opening has looked at what was set aside before. */
  private opening = true;
  /** What the person is looking at under "not saved". */
  private open = new Set<string>();
  constructor(
    readonly store: LocalStore,
    private transport: Transport,
    private options: SyncOptions = {},
  ) {
    this.online = options.online ?? (() => typeof navigator === "undefined" || navigator.onLine);
    this.visible =
      options.visible ?? (() => typeof document === "undefined" || document.visibilityState === "visible");
    this.now = options.now ?? Date.now;
    this.unsubscribe = store.subscribe(() => this.refreshStatus());
    this.refreshStatus();
  }
  private refreshStatus() {
    this.status.update(this.store.getSnapshot(), this.online() && !this.unavailable, this.busy, this.reached);
  }
  private trigger = () => {
    void this.run().catch(() => {
      this.unavailable = true;
      this.refreshStatus();
    });
  };
  start() {
    if (this.interval) return;
    this.events = this.options.events ?? (typeof window === "undefined" ? undefined : window);
    this.events?.addEventListener("online", this.trigger);
    this.events?.addEventListener("focus", this.trigger);
    this.interval = setInterval(() => {
      if (this.visible()) this.trigger();
    }, 30000);
    this.trigger();
  }
  /** Keeps a save that was set aside from going out while the person is looking at it. Call the answer when done. */
  keepStill(op_id: string): () => void {
    this.open.add(op_id);
    return () => this.open.delete(op_id);
  }
  /** Try now, whatever the waiting time after earlier failures. */
  async retryNow(): Promise<void> {
    this.resumeAt = 0;
    await this.store.update(state => {
      // A save the server could not finish keeps its pause: quick taps must not use up its tries.
      for (const i of state.outbox) if (!i.failures) delete i.retry_at;
    });
    await this.run();
  }
  stop() {
    this.active = false;
    this.generation++;
    this.controller.abort();
    clearTimeout(this.retry);
    clearInterval(this.interval);
    this.events?.removeEventListener("online", this.trigger);
    this.events?.removeEventListener("focus", this.trigger);
    this.unsubscribe();
  }
  async run(): Promise<void> {
    if (!this.active) return;
    if (this.running) {
      this.again = true;
      return this.running;
    }
    const generation = this.generation;
    const alive = () => this.active && this.generation === generation;
    const work = async () => {
      // Only the holder of the lock sends, so what is still "sending" here was cut off when the app closed.
      if (alive() && this.store.getSnapshot().outbox.some(i => i.status === "sending")) await this.cutOff();
      if (!alive() || !this.online()) {
        this.refreshStatus();
        return;
      }
      if (this.resumeAt > this.now()) {
        this.unavailable = true;
        this.schedule(this.resumeAt - this.now());
        this.refreshStatus();
        return;
      }
      this.busy = true;
      this.unavailable = false;
      this.refreshStatus();
      try {
        if (this.options.ready && !(await this.options.ready())) {
          this.unavailable = true;
          const delay = backoff[Math.min(this.readFailures++, 4)]!;
          this.resumeAt = this.now() + delay;
          this.schedule(delay);
          return;
        }
        await this.store.reload();
        if (!alive()) return;
        await this.cutOff();
        await this.pull(alive);
        this.reached = true;
        this.readFailures = 0;
        this.resumeAt = 0;
        if (this.opening)
          await this.store.update(state => {
            for (const i of state.outbox) if (aside(i)) delete i.retry_at;
          });
        this.opening = false;
        // Saves the server has answered since the last read of its changes.
        let unread = 0;
        const readBack = async () => {
          await this.pull(alive);
          unread = 0;
        };
        while (alive() && this.online()) {
          const state = this.store.getSnapshot(),
            held = heldItems(state.outbox, state);
          // A longer pause than any we set means that the clock of this device was put back.
          const wait = (i: OutboxItem, longest: number) => {
            const ms = (i.retry_at ?? 0) - this.now();
            return ms > 0 && ms <= longest ? ms : 0;
          };
          const missing = heldItems(state.outbox, state, refused),
            later = ordered(state.outbox).filter(
              i => aside(i) && !missing.has(i.op_id) && !this.open.has(i.op_id),
            );
          const item =
            ordered(state.outbox).find(i => !inReview(i) && !held.has(i.op_id)) ??
            later.find(i => !wait(i, LATER));
          if (!item) {
            if (!unread) {
              if (later.length) this.schedule(Math.min(...later.map(i => wait(i, LATER))));
              break;
            }
            // Work added while this reads goes out too.
            await readBack();
            continue;
          }
          const again = aside(item),
            pause = again ? 0 : wait(item, backoff.at(-1)!);
          if (pause) {
            this.schedule(pause);
            this.unavailable = !item.failures;
            break;
          }
          let sending: OutboxItem | undefined,
            stopped = false;
          await this.store.update(current => {
            const i = current.outbox.find(i => i.op_id === item.op_id);
            // The person decided about it meanwhile.
            if (!i || inReview(i) !== again || refused(i)) return;
            if (!i.prepared && i.after_op_id && (i.fn === "update_entry" || i.fn === "delete_entry")) {
              const version = current.meta.acknowledgements[i.after_op_id];
              if (version === undefined) return;
              if (i.fn === "update_entry") i.args.p = { ...object(i.args.p), version };
              else i.args.p_version = version;
            }
            if (
              !i.prepared &&
              (mergeEdit(i, current.entries.find(r => r.id === target(i))?.server) ||
                mergeDetails(i, detailRow(current, i)))
            ) {
              persistProjection(current);
              stopped = true;
              return;
            }
            i.prepared = true;
            i.status = "sending";
            // Sent before and still here: that try ended without a yes or a no.
            if (i.attempts) i.unsure = true;
            i.attempts++;
            delete i.retry_at;
            delete i.waits_for;
            sending = structuredClone(i);
          });
          if (stopped && alive()) continue;
          if (!sending || !alive()) break;
          let result: unknown;
          try {
            result = await this.transport.rpc(sending.fn, sending.args, this.controller.signal);
          } catch (error) {
            if (!alive()) return;
            const e = transient(appError(error)),
              failed = e.code === "server";
            await this.store.update(current => {
              const i = current.outbox.find(i => i.op_id === item.op_id);
              if (!i) return;
              if (e.retryable) {
                i.status = again ? "rejected" : "queued";
                i.unsure = true;
                if (failed) i.failures = (i.failures ?? 0) + 1;
                i.retry_at =
                  this.now() +
                  (failed && again ? LATER : backoff[Math.min((failed ? i.failures! : i.attempts) - 1, 4)]!);
              } else if (!final.has(e.code) && blockedBy(current, i, e.code)) {
                // Counted here on top of work that is set aside, so the person did nothing wrong: it goes out after that.
                i.waits_for = blockedBy(current, i, e.code)!.op_id;
                i.status = "queued";
                i.attempts = 0;
                delete i.failures;
                delete i.error;
                delete i.unsure;
              } else if (again && !final.has(e.code) && e.code !== "name_taken" && mayFollow(current, i)) {
                // Still set aside: newer work that is set aside too may bring what it lacks.
                i.status = "rejected";
                i.retry_at = this.now() + LATER;
                delete i.unsure;
              } else {
                i.status = "rejected";
                // A refusal without a code did not come from the books, so they may have saved it.
                if (e.code === "request") i.unsure = true;
                i.error = {
                  code: e.code,
                  message: e.message,
                  retryable: false,
                };
              }
              persistProjection(current);
            });
            if (failed && (sending.failures ?? 0) + 1 >= TRIES) {
              // An earlier try whose answer was lost may have been saved, so look first.
              await readBack();
              if (!alive()) return;
              await this.store.update(current => setAside(current, item.op_id, this.now()));
              continue;
            }
            if (e.retryable) {
              this.unavailable = !failed && e.code !== "busy";
              this.schedule(
                this.store.getSnapshot().outbox.find(i => i.op_id === item.op_id)!.retry_at! - this.now(),
              );
              break;
            }
            if (e.code === "conflict" && sending.was) {
              // A person or an item: read the newer change, then put this one on top of it or stop for review.
              await readBack();
              if (!alive()) return;
              await this.store.update(current => {
                const i = current.outbox.find(i => i.op_id === item.op_id);
                mergeDetails(i, detailRow(current, i));
                persistProjection(current);
              });
              continue;
            }
            if (e.code === "conflict") {
              const id = target(sending),
                row = id ? await this.transport.entry(state.meta.orgId, id, this.controller.signal) : null;
              if (!alive()) return;
              await this.store.update(current => {
                if (row) {
                  saveServerEntry(current, row);
                  mergeEdit(
                    current.outbox.find(i => i.op_id === item.op_id),
                    row,
                  );
                } else current.entries = current.entries.filter(e => e.id !== id);
                persistProjection(current);
              });
              await readBack();
            } else unread++;
            continue;
          }
          if (!alive()) return;
          let kept = true;
          await this.store.update(current => {
            current.outbox = current.outbox.filter(i => i.op_id !== item.op_id);
            const row = object(result);
            if (Array.isArray(row.lines) && typeof row.id === "string") {
              saveServerEntry(current, result as ServerEntry);
              current.meta.acknowledgements[item.op_id] = (result as ServerEntry).edit_version;
            } else if (["save_person", "save_account", "save_item", "save_bill"].includes(item.fn)) {
              if (row.org_id !== current.meta.orgId)
                throw new AppError("sync_scope", "The server returned another business's data");
              const table =
                item.fn === "save_person"
                  ? "people"
                  : item.fn === "save_item"
                    ? "items"
                    : item.fn === "save_bill"
                      ? "bills"
                      : "accounts";
              const at = current[table].findIndex(v => v.id === row.id);
              if (at < 0) (current[table] as unknown[]).push(result);
              // The first answer, given again, can be older than what has been read since.
              else if (!(current[table][at]!.version > Number(row.version)))
                (current[table] as unknown[])[at] = result;
            } else kept = false;
            const needed = new Set(current.outbox.map(i => i.after_op_id));
            for (const key of Object.keys(current.meta.acknowledgements))
              if (!needed.has(key)) delete current.meta.acknowledgements[key];
            persistProjection(current);
          });
          // Business details and closing the books come back only by reading them.
          if (++unread >= READ_BACK || !kept) await readBack();
        }
      } catch (error) {
        if (alive()) {
          // A pull that hits an expired sign-in retries too, after the session renews.
          const e = transient(appError(error));
          this.unavailable = true;
          if (e.retryable) {
            const delay = backoff[Math.min(this.readFailures++, 4)]!;
            this.resumeAt = this.now() + delay;
            this.schedule(delay);
          }
        }
      } finally {
        this.busy = false;
        if (alive()) this.refreshStatus();
      }
    };
    this.running = exclusive(this.store.name, async () => {
      do {
        this.again = false;
        await work();
      } while (this.again && alive());
    }).finally(() => {
      this.running = undefined;
    });
    return this.running;
  }
  private async cutOff() {
    await this.store.update(state => {
      for (const i of state.outbox) {
        if (i.status === "sending") {
          i.status = aside(i) ? "rejected" : "queued";
          i.unsure = true;
        }
      }
    });
  }
  private schedule(ms: number) {
    clearTimeout(this.retry);
    if (this.active) this.retry = setTimeout(this.trigger, Math.max(0, ms));
  }
  private async pull(alive: () => boolean) {
    let more = true;
    while (more && alive()) {
      const state = this.store.getSnapshot(),
        cursor = state.meta.cursor;
      const page = await this.transport.rpc<PullPage>(
        "pull_changes",
        { p_org: state.meta.orgId, p_after: cursor, p_limit: 500 },
        this.controller.signal,
      );
      if (!alive()) return;
      if (page.more && page.cursor <= cursor)
        throw new AppError("sync_data", "The sync position did not move");
      await this.store.update(current => {
        applyPage(current, page);
        if (!page.more) current.meta.synced_at = new Date(this.now()).toISOString();
      });
      more = page.more;
    }
  }
}

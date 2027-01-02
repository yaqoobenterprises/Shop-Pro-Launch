import { Auth, getAuth } from "./auth";
import { BookStore } from "./book-store";
import { Atom } from "./observable";
import { Organizations } from "./org";
import { openLocalStore, type LocalStore } from "./store";
import { Sync } from "./sync";
import { appError, AppError, SupabaseTransport } from "./supabase";
export type AppPhase =
  "starting" | "signed-out" | "mfa" | "no-business" | "first-sync" | "offline-first-open" | "ready";
export interface Workspace {
  orgs: Organizations | null;
  store: LocalStore | null;
  book: BookStore | null;
  sync: Sync | null;
  error: AppError | null;
}
const empty = (): Workspace => ({ orgs: null, store: null, book: null, sync: null, error: null });
const online = () => typeof navigator === "undefined" || navigator.onLine;
export class DataRuntime {
  readonly workspace$ = new Atom<Workspace>(empty());
  readonly phase$ = new Atom<AppPhase>("starting");
  private userId: string | null = null;
  private revision = 0;
  private disposed = false;
  private listed = false;
  private stopAuth: () => void;
  private stopState?: () => void;
  private stopOrg?: () => void;
  private stopStore?: () => void;
  private opening?: { key: string; promise: Promise<void> };
  private timer?: ReturnType<typeof setTimeout>;
  private listFailures = 0;
  private refreshing?: { userId: string | null; promise: Promise<void> };
  private frame?: number;
  constructor(
    readonly auth: Auth = getAuth(),
    private storage: Pick<Storage, "getItem" | "setItem"> | undefined = typeof localStorage === "undefined"
      ? undefined
      : localStorage,
  ) {
    this.stopAuth = auth.session$.subscribe(() => {
      const id = auth.session$.getSnapshot()?.user.id ?? null;
      if (id !== this.userId) {
        this.revision++;
        this.stopOrg?.();
        this.release();
        this.userId = null;
        this.workspace$.set(empty());
        this.phase$.set(id ? "starting" : "signed-out");
        queueMicrotask(() => {
          void this.activate();
        });
      }
    });
    this.stopState = auth.state$?.subscribe(() => this.updatePhase());
    if (typeof window !== "undefined") window.addEventListener("online", this.onOnline);
    void auth.ready.then(() => this.activate()).catch(error => this.setError(error));
  }
  private onOnline = () => {
    void this.refresh();
  };
  private setError(error: unknown) {
    if (!this.disposed) {
      this.workspace$.set({ ...this.workspace$.getSnapshot(), error: appError(error) });
      this.updatePhase();
    }
  }
  private release() {
    this.stopStore?.();
    this.stopStore = undefined;
    const w = this.workspace$.getSnapshot();
    w.sync?.stop();
    w.book?.dispose();
    w.store?.close();
  }
  private updatePhase() {
    if (this.disposed) return;
    const w = this.workspace$.getSnapshot(),
      session = this.auth.session$.getSnapshot();
    const a = this.auth.state$?.getSnapshot();
    this.phase$.set(
      !session
        ? a?.starting
          ? "starting"
          : "signed-out"
        : a?.mfa
          ? "mfa"
          : w.store?.getSnapshot().meta.synced_at
            ? "ready"
            : !online() || a?.offline || w.error?.retryable
              ? "offline-first-open"
              : this.listed && !w.orgs?.selected$.getSnapshot()
                ? "no-business"
                : "first-sync",
    );
  }
  private async activate() {
    if (this.disposed) return;
    const id = this.auth.session$.getSnapshot()?.user.id ?? null;
    if (!id) {
      this.updatePhase();
      return;
    }
    if (id === this.userId) return;
    this.userId = id;
    this.listed = false;
    const orgs = new Organizations(this.auth.client, id, this.storage);
    this.workspace$.set({ ...empty(), orgs });
    this.stopOrg = orgs.selected$.subscribe(() => {
      void this.attach(orgs).catch(e => this.setError(e));
    });
    await this.attach(orgs);
    if (this.disposed || this.userId !== id) return;
    this.updatePhase();
    // Let local data paint before SDK initialization, business listing or sync.
    if (typeof requestAnimationFrame === "function")
      this.frame = requestAnimationFrame(() => {
        if (this.disposed) return;
        this.timer = setTimeout(() => {
          void this.refresh();
        }, 0);
      });
    else
      this.timer = setTimeout(() => {
        void this.refresh();
      }, 0);
  }
  refresh(): Promise<void> {
    const userId = this.userId;
    if (this.refreshing?.userId === userId) return this.refreshing.promise;
    const promise = this.refreshCloud()
      .catch(e => {
        if (this.userId === userId) this.setError(e);
      })
      .finally(() => {
        if (this.refreshing?.promise === promise) this.refreshing = undefined;
      });
    this.refreshing = { userId, promise };
    return promise;
  }
  private async refreshCloud() {
    if (this.disposed || !online()) {
      this.updatePhase();
      return;
    }
    const orgs = this.workspace$.getSnapshot().orgs;
    if (!orgs) return;
    if (this.auth.refresh ? !(await this.auth.refresh()) : await this.auth.needsMfa()) {
      this.updatePhase();
      // Sync owns retry deadlines even when authentication is temporarily unavailable.
      void this.workspace$.getSnapshot().sync?.run();
      if (this.auth.state$?.getSnapshot().offline) this.retryList();
      return;
    }
    if (this.userId !== orgs.userId || this.disposed) return;
    try {
      await orgs.list();
    } catch (error) {
      // The list of businesses can wait. The books that are open keep syncing with their own retries.
      if (this.userId === orgs.userId && !this.disposed) {
        this.workspace$.getSnapshot().sync?.start();
        this.retryList();
      }
      throw error;
    }
    if (this.userId !== orgs.userId || this.disposed) return;
    this.listed = true;
    this.listFailures = 0;
    await this.attach(orgs);
    this.updatePhase();
    const sync = this.workspace$.getSnapshot().sync;
    sync?.start();
    await sync?.run();
  }
  private retryList() {
    clearTimeout(this.timer);
    const delay = [2000, 5000, 10000, 30000][Math.min(this.listFailures++, 3)]!;
    this.timer = setTimeout(() => {
      void this.refresh();
    }, delay);
  }
  private attach(orgs: Organizations): Promise<void> {
    const id = orgs.selected$.getSnapshot(),
      key = `${orgs.userId}:${id}`;
    if (this.opening?.key === key) return this.opening.promise;
    const promise = this.attachStore(orgs, id).finally(() => {
      if (this.opening?.promise === promise) this.opening = undefined;
    });
    this.opening = { key, promise };
    return promise;
  }
  private async attachStore(orgs: Organizations, id: string | null) {
    if (this.disposed || this.userId !== orgs.userId) return;
    if (id && this.workspace$.getSnapshot().store?.getSnapshot().meta.orgId === id) return;
    this.release();
    this.workspace$.set({ ...empty(), orgs });
    const revision = ++this.revision;
    if (!id) {
      this.updatePhase();
      return;
    }
    const store = await openLocalStore(orgs.userId, id);
    if (
      this.disposed ||
      revision !== this.revision ||
      this.userId !== orgs.userId ||
      orgs.selected$.getSnapshot() !== id
    ) {
      store.close();
      return;
    }
    const sync = new Sync(store, new SupabaseTransport(this.auth.client), {
      ready: async () =>
        this.userId === orgs.userId &&
        (this.auth.refresh ? await this.auth.refresh() : !(await this.auth.needsMfa())),
    });
    const book = new BookStore(
      store,
      () => {
        void sync.run();
      },
      () => online() && sync.status.getSnapshot().state !== "offline",
    );
    this.workspace$.set({ orgs, store, book, sync, error: null });
    this.stopStore = store.subscribe(() => this.updatePhase());
    this.updatePhase();
    // The deferred cloud startup runs sync; attach itself performs no network I/O.
    if (this.listed) sync.start();
  }
  async openBusiness(id: string) {
    const orgs = this.workspace$.getSnapshot().orgs;
    if (!orgs) throw new AppError("auth", "Sign in first");
    orgs.select(id);
    await this.attach(orgs);
    const w = this.workspace$.getSnapshot();
    w.sync?.start();
    await w.sync?.run();
    if (!w.book?.getSnapshot() || !w.store?.getSnapshot().meta.synced_at)
      throw new AppError("network", "Connect to open your books", true);
    return w.book;
  }
  dispose() {
    this.disposed = true;
    this.revision++;
    clearTimeout(this.timer);
    if (this.frame !== undefined && typeof cancelAnimationFrame === "function")
      cancelAnimationFrame(this.frame);
    this.stopAuth();
    this.stopState?.();
    this.stopOrg?.();
    this.release();
    if (typeof window !== "undefined") window.removeEventListener("online", this.onOnline);
  }
}

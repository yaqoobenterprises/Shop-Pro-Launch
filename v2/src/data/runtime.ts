import { Auth, getAuth } from "./auth";
import { BookStore } from "./book-store";
import { Atom } from "./observable";
import { Organizations } from "./org";
import { openLocalStore, type LocalStore } from "./store";
import { Sync } from "./sync";
import { appError, AppError, SupabaseTransport } from "./supabase";
export interface Workspace {
  orgs: Organizations | null;
  store: LocalStore | null;
  book: BookStore | null;
  sync: Sync | null;
  error: AppError | null;
}
export class DataRuntime {
  readonly workspace$ = new Atom<Workspace>({
    orgs: null,
    store: null,
    book: null,
    sync: null,
    error: null,
  });
  private userId: string | null = null;
  private revision = 0;
  private disposed = false;
  private stopAuth: () => void;
  private stopOrg?: () => void;
  constructor(
    readonly auth: Auth = getAuth(),
    private storage:
      Pick<Storage, "getItem" | "setItem"> | undefined = typeof localStorage ===
    "undefined"
      ? undefined
      : localStorage,
  ) {
    this.stopAuth = auth.session$.subscribe(() => {
      if ((auth.session$.getSnapshot()?.user.id ?? null) !== this.userId) {
        this.revision++;
        this.stopOrg?.();
        this.release();
        this.userId = null;
        this.workspace$.set({
          orgs: null,
          store: null,
          book: null,
          sync: null,
          error: null,
        });
      }
      queueMicrotask(() => {
        void this.activate().catch((e) => this.setError(e));
      });
    });
    void auth.ready
      .then(() => this.activate())
      .catch((error) => this.setError(error));
  }
  private setError(error: unknown) {
    if (!this.disposed)
      this.workspace$.set({
        ...this.workspace$.getSnapshot(),
        error: appError(error),
      });
  }
  private release() {
    const w = this.workspace$.getSnapshot();
    w.sync?.stop();
    w.book?.dispose();
    w.store?.close();
  }
  private async activate() {
    if (this.disposed) return;
    const id = this.auth.session$.getSnapshot()?.user.id ?? null;
    if (id === this.userId) {
      const w = this.workspace$.getSnapshot();
      if (id && w.orgs && !(await this.auth.needsMfa())) {
        await w.orgs.list();
        await this.attach(w.orgs);
      }
      void this.workspace$.getSnapshot().sync?.run();
      return;
    }
    this.userId = id;
    const revision = ++this.revision;
    this.stopOrg?.();
    this.release();
    this.workspace$.set({
      orgs: null,
      store: null,
      book: null,
      sync: null,
      error: null,
    });
    if (!id) return;
    const orgs = new Organizations(this.auth.client, id, this.storage);
    this.workspace$.set({ ...this.workspace$.getSnapshot(), orgs });
    this.stopOrg = orgs.selected$.subscribe(() => {
      void this.attach(orgs).catch((e) => this.setError(e));
    });
    try {
      if (!(await this.auth.needsMfa())) await orgs.list();
    } catch (error) {
      if (!appError(error).retryable) {
        this.setError(error);
        return;
      }
    }
    if (!this.disposed && revision === this.revision) await this.attach(orgs);
  }
  private async attach(orgs: Organizations) {
    if (this.disposed || this.userId !== orgs.userId) return;
    const id = orgs.selected$.getSnapshot(),
      current = this.workspace$.getSnapshot();
    if (current.store?.getSnapshot().meta.orgId === id) {
      void current.sync?.run();
      return;
    }
    this.release();
    this.workspace$.set({
      orgs,
      store: null,
      book: null,
      sync: null,
      error: null,
    });
    const revision = ++this.revision;
    if (!id) return;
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
        this.userId === orgs.userId && !(await this.auth.needsMfa()),
    });
    const book = new BookStore(
      store,
      () => {
        void sync.run();
      },
      () =>
        (typeof navigator === "undefined" || navigator.onLine) &&
        sync.status.getSnapshot().state !== "offline",
    );
    this.workspace$.set({ orgs, store, book, sync, error: null });
    sync.start();
  }
  dispose() {
    this.disposed = true;
    this.revision++;
    this.stopAuth();
    this.stopOrg?.();
    this.release();
  }
}

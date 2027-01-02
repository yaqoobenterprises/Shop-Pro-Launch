import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { Atom } from "./observable";
import { appError, AppError, getSupabase, readStoredSession } from "./supabase";
function authFailure(error: unknown) {
  const mapped = appError(error),
    e = error as { code?: string; message?: string };
  return e?.code ? new AppError(e.code, e.message ?? mapped.message, mapped.retryable) : mapped;
}
export const sessionEnded = "Your session ended. Sign in again.";
export interface AuthState {
  starting: boolean;
  mfa: boolean;
  ended: boolean;
  offline: boolean;
}
function cachedMfa(session: Session | null) {
  if (!session?.user.factors?.some(f => f.factor_type === "totp" && f.status === "verified")) return false;
  try {
    return (
      JSON.parse(atob(session.access_token.split(".")[1]!.replaceAll("-", "+").replaceAll("_", "/"))).aal !==
      "aal2"
    );
  } catch {
    return true;
  }
}
export class Auth {
  readonly session$: Atom<Session | null>;
  readonly state$: Atom<AuthState>;
  private subscription?: { unsubscribe(): void };
  private revision = 0;
  private explicitSignOut = false;
  private refreshing?: { userId: string | null; promise: Promise<boolean> };
  readonly ready: Promise<void>;
  constructor(
    readonly client: SupabaseClient,
    stored: Session | null = null,
  ) {
    this.session$ = new Atom(stored);
    this.state$ = new Atom({ starting: !stored, mfa: cachedMfa(stored), ended: false, offline: false });
    // A stored identity opens local books immediately. SDK initialization and
    // refresh wait until the runtime has attached the device's books and painted.
    this.ready = stored ? Promise.resolve() : this.restore();
  }
  private listen() {
    if (this.subscription) return;
    this.subscription = this.client.auth.onAuthStateChange((event, session) => {
      if (event === "INITIAL_SESSION" && !session && this.session$.getSnapshot()) return;
      this.revision++;
      const ended = event === "SIGNED_OUT" && !this.explicitSignOut && !!this.session$.getSnapshot();
      this.session$.set(session);
      this.state$.set({
        starting: false,
        mfa: cachedMfa(session),
        ended: session ? false : ended || this.state$.getSnapshot().ended,
        offline: false,
      });
    }).data.subscription;
  }
  private end() {
    this.session$.set(null);
    this.state$.set({ starting: false, mfa: false, ended: true, offline: false });
  }
  private async restore() {
    this.listen();
    const revision = this.revision;
    try {
      const { data, error } = await this.client.auth.getSession();
      if (error) throw error;
      if (revision === this.revision) this.session$.set(data.session);
      this.state$.set({ ...this.state$.getSnapshot(), starting: false });
    } catch (error) {
      if (revision !== this.revision) return;
      if (appError(error).retryable) {
        this.state$.set({ ...this.state$.getSnapshot(), starting: false, offline: true });
      } else this.end();
    }
  }
  refresh(): Promise<boolean> {
    const userId = this.session$.getSnapshot()?.user.id ?? null;
    if (this.refreshing?.userId === userId) return this.refreshing.promise;
    const promise = this.refreshSession().finally(() => {
      if (this.refreshing?.promise === promise) this.refreshing = undefined;
    });
    this.refreshing = { userId, promise };
    return promise;
  }
  private async refreshSession() {
    this.listen();
    const revision = this.revision,
      userId = this.session$.getSnapshot()?.user.id ?? null;
    try {
      const r = await this.client.auth.getSession();
      if (r.error) throw r.error;
      if (revision !== this.revision && this.session$.getSnapshot()?.user.id !== r.data.session?.user.id)
        return false;
      if (!r.data.session) {
        if (this.session$.getSnapshot()) this.end();
        return false;
      }
      this.session$.set(r.data.session);
      const level = await this.client.auth.mfa.getAuthenticatorAssuranceLevel();
      if (level.error) throw level.error;
      if (this.session$.getSnapshot()?.user.id !== r.data.session.user.id) return false;
      const mfa = level.data.nextLevel === "aal2" && level.data.currentLevel !== "aal2";
      this.state$.set({ starting: false, mfa, ended: false, offline: false });
      return !mfa;
    } catch (error) {
      if (revision !== this.revision && (this.session$.getSnapshot()?.user.id ?? null) !== userId)
        return false;
      if (appError(error).retryable) {
        this.state$.set({ ...this.state$.getSnapshot(), starting: false, offline: true });
        return false;
      }
      this.end();
      return false;
    }
  }
  async signUp(email: string, password: string, name?: string) {
    this.listen();
    const r = await this.client.auth.signUp({
      email,
      password,
      ...(name ? { options: { data: { name } } } : {}),
    });
    if (r.error) throw authFailure(r.error);
    if (r.data.session) this.session$.set(r.data.session);
    return r.data;
  }
  async signIn(email: string, password: string) {
    this.listen();
    const r = await this.client.auth.signInWithPassword({ email, password });
    if (r.error) throw authFailure(r.error);
    this.state$.set({ ...this.state$.getSnapshot(), ended: false });
    this.session$.set(r.data.session);
    return r.data;
  }
  async signOut() {
    this.explicitSignOut = true;
    try {
      // Local scope removes the local session even offline; other devices retain theirs.
      const r = await this.client.auth.signOut({ scope: "local" });
      if (r.error && !appError(r.error).retryable) throw authFailure(r.error);
      this.session$.set(null);
      this.state$.set({ starting: false, mfa: false, ended: true, offline: false });
    } finally {
      this.explicitSignOut = false;
    }
  }
  async enrollTotp() {
    const r = await this.client.auth.mfa.enroll({ factorType: "totp" });
    if (r.error) throw authFailure(r.error);
    return { id: r.data.id, qr: r.data.totp.qr_code, secret: r.data.totp.secret, uri: r.data.totp.uri };
  }
  async verifyTotp(factorId: string, code: string) {
    const r = await this.client.auth.mfa.challengeAndVerify({ factorId, code });
    if (r.error) throw authFailure(r.error);
    this.state$.set({ ...this.state$.getSnapshot(), mfa: await this.needsMfa(), offline: false });
    return r.data;
  }
  async needsMfa() {
    const r = await this.client.auth.mfa.getAuthenticatorAssuranceLevel();
    if (r.error) throw authFailure(r.error);
    return r.data.nextLevel === "aal2" && r.data.currentLevel !== "aal2";
  }
  async unenrollTotp(factorId: string, code: string) {
    await (await import("./auth-security")).unenrollTotp(this.client, factorId, code);
    await this.refresh();
  }
  async changePassword(current: string, password: string) {
    return (await import("./auth-security")).changePassword(this.client, current, password);
  }
  dispose() {
    this.subscription?.unsubscribe();
  }
}
let singleton: Auth | undefined;
export function getAuth() {
  return (singleton ??= new Auth(getSupabase(), readStoredSession()));
}
export const session$ = {
  subscribe: (listener: () => void) => getAuth().session$.subscribe(listener),
  getSnapshot: () => getAuth().session$.getSnapshot(),
};
export const signUp = (email: string, password: string, name?: string) =>
  getAuth().signUp(email, password, name);
export const signIn = (email: string, password: string) => getAuth().signIn(email, password);
export const signOut = () => getAuth().signOut();
export const enrollTotp = () => getAuth().enrollTotp();
export const verifyTotp = (factorId: string, code: string) => getAuth().verifyTotp(factorId, code);
export const needsMfa = () => getAuth().needsMfa();

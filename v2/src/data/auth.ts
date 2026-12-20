import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { Atom } from "./observable";
import { appError, getSupabase } from "./supabase";
export class Auth {
  readonly session$ = new Atom<Session | null>(null);
  private subscription: { unsubscribe(): void };
  private revision = 0;
  readonly ready: Promise<void>;
  constructor(readonly client: SupabaseClient) {
    this.subscription = client.auth.onAuthStateChange((_event, session) => {
      this.revision++;
      this.session$.set(session);
    }).data.subscription;
    const revision = this.revision;
    this.ready = client.auth.getSession().then(({ data, error }) => {
      if (error) throw appError(error);
      if (revision === this.revision) this.session$.set(data.session);
    });
  }
  async signUp(email: string, password: string) {
    const r = await this.client.auth.signUp({ email, password });
    if (r.error) throw appError(r.error);
    return r.data;
  }
  async signIn(email: string, password: string) {
    const r = await this.client.auth.signInWithPassword({ email, password });
    if (r.error) throw appError(r.error);
    return r.data;
  }
  async signOut() {
    const r = await this.client.auth.signOut();
    if (r.error) throw appError(r.error);
    this.session$.set(null);
  }
  async enrollTotp() {
    const r = await this.client.auth.mfa.enroll({ factorType: "totp" });
    if (r.error) throw appError(r.error);
    return {
      id: r.data.id,
      qr: r.data.totp.qr_code,
      secret: r.data.totp.secret,
      uri: r.data.totp.uri,
    };
  }
  async verifyTotp(factorId: string, code: string) {
    const r = await this.client.auth.mfa.challengeAndVerify({ factorId, code });
    if (r.error) throw appError(r.error);
    return r.data;
  }
  async needsMfa() {
    const r = await this.client.auth.mfa.getAuthenticatorAssuranceLevel();
    if (r.error) throw appError(r.error);
    return r.data.nextLevel === "aal2" && r.data.currentLevel !== "aal2";
  }
  dispose() {
    this.subscription.unsubscribe();
  }
}
let singleton: Auth | undefined;
export function getAuth() {
  return (singleton ??= new Auth(getSupabase()));
}
export const session$ = {
  subscribe: (listener: () => void) => getAuth().session$.subscribe(listener),
  getSnapshot: () => getAuth().session$.getSnapshot(),
};
export const signUp = (email: string, password: string) =>
  getAuth().signUp(email, password);
export const signIn = (email: string, password: string) =>
  getAuth().signIn(email, password);
export const signOut = () => getAuth().signOut();
export const enrollTotp = () => getAuth().enrollTotp();
export const verifyTotp = (factorId: string, code: string) =>
  getAuth().verifyTotp(factorId, code);
export const needsMfa = () => getAuth().needsMfa();

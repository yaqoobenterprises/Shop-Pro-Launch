// Shell screenshot fixture. Loaded only by the development entry point.
import type { Session, SupabaseClient, AuthChangeEvent } from "@supabase/supabase-js";
import { Auth } from "../data/auth";
import { DataRuntime } from "../data/runtime";
import { openLocalStore } from "../data/store";
import { persistProjection } from "../data/projection";
import type { PullPage } from "../data/types";
import fixture from "./shell-fixture.json";
import { booksSampleBook } from "./books-fixture";
import { sampleBook, bookPage, transactionVolumeBook } from "./daily-fixture";
export async function createShellRuntime() {
  const screen = new URLSearchParams(location.search).get("screen") ?? "overview";
  const org = fixture.organization,
    userId = fixture.userId;
  let hasBusiness = !["sign-in", "sign-up", "setup", "mfa", "forgot", "verify", "reset"].includes(screen);
  let needsMfa = screen === "mfa";
  let current: Session | null = ["sign-in", "sign-up", "forgot", "verify"].includes(screen)
    ? null
    : ({
        access_token: `synthetic.${btoa(JSON.stringify({ aal: "aal1" }))}.fixture`,
        refresh_token: "synthetic-refresh",
        expires_at: 4102444800,
        expires_in: 3600,
        token_type: "bearer",
        user: {
          id: userId,
          email: "ali@example.test",
          user_metadata: { name: "Ali Raza" },
          app_metadata: {},
          aud: "authenticated",
          created_at: "2020-01-01T00:00:00Z",
          factors: needsMfa
            ? [
                {
                  id: "synthetic-factor",
                  factor_type: "totp",
                  status: "verified",
                  created_at: "2020-01-01T00:00:00Z",
                  updated_at: "2020-01-01T00:00:00Z",
                },
              ]
            : [],
        },
      } as Session);
  const defaultSession =
    current ??
    ({
      access_token: "synthetic",
      refresh_token: "synthetic",
      expires_at: 4102444800,
      expires_in: 3600,
      token_type: "bearer",
      user: {
        id: userId,
        email: "ali@example.test",
        user_metadata: { name: "Ali Raza" },
        app_metadata: {},
        aud: "authenticated",
        created_at: "2020-01-01T00:00:00Z",
      },
    } as Session);
  const listeners = new Set<(event: AuthChangeEvent, session: Session | null) => void>();
  const emit = (event: AuthChangeEvent, session: Session | null) => {
    current = session;
    for (const cb of listeners) cb(event, session);
  };
  const requested = new URLSearchParams(location.search);
  const books = requested.get("books") === "1";
  let verified = false;
  const daily = requested.get("daily") === "1" || books;
  const volume = Number(requested.get("volume"));
  const page: PullPage = daily
    ? bookPage(
        books
          ? booksSampleBook()
          : volume > 0
            ? transactionVolumeBook(volume)
            : sampleBook(screen === "first-run"),
      )
    : ({
        cursor: 1,
        more: false,
        organization: org,
        accounts: fixture.accounts,
        people: fixture.people,
        items: fixture.items,
        entries: [],
      } as PullPage);
  const client = {
    auth: {
      onAuthStateChange: (cb: (event: AuthChangeEvent, session: Session | null) => void) => {
        listeners.add(cb);
        return { data: { subscription: { unsubscribe: () => listeners.delete(cb) } } };
      },
      getSession: async () => ({ data: { session: current }, error: null }),
      signInWithPassword: async () => {
        emit("SIGNED_IN", defaultSession);
        return { data: { session: current }, error: null };
      },
      signUp: async () => ({ data: { session: null, user: defaultSession.user }, error: null }),
      signOut: async () => {
        emit("SIGNED_OUT", null);
        return { error: null };
      },
      verifyOtp: async () => {
        emit("SIGNED_IN", defaultSession);
        return { data: { session: current }, error: null };
      },
      resend: async () => ({ error: null }),
      resetPasswordForEmail: async () => ({ error: null }),
      updateUser: async () => ({ error: null }),
      mfa: {
        getAuthenticatorAssuranceLevel: async () => ({
          data: { currentLevel: needsMfa ? "aal1" : "aal2", nextLevel: "aal2" },
          error: null,
        }),
        listFactors: async () => ({
          data: { totp: books && !verified ? [] : [{ id: "synthetic-factor", status: "verified" }] },
          error: null,
        }),
        enroll: async () => ({
          data: {
            id: "synthetic-factor",
            totp: {
              qr_code:
                '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><title>Synthetic authenticator</title></svg>',
              secret: "JBSWY3DPEHPK3PXP",
              uri: "otpauth://totp/Fixture",
            },
          },
          error: null,
        }),
        unenroll: async () => {
          verified = false;
          return { data: {}, error: null };
        },
        challengeAndVerify: async ({ code }: { code: string }) => {
          if (code !== "123456") return { error: { code: "mfa_verification_failed" } };
          needsMfa = false;
          verified = true;
          return { data: {}, error: null };
        },
      },
    },
    from: () => ({
      select: () => ({
        eq: () => ({ eq: async () => ({ data: hasBusiness ? [{ organizations: org }] : [], error: null }) }),
      }),
    }),
    rpc: (fn: string) => {
      const result = fn === "create_organization" ? ((hasBusiness = true), org.id) : page;
      const response = { data: result, error: null };
      return Object.assign(Promise.resolve(response), { abortSignal: () => Promise.resolve(response) });
    },
  } as unknown as SupabaseClient;
  const store = await openLocalStore(userId, org.id);
  if (screen !== "offline-first-open")
    await store.update(s => {
      s.organizations = [org];
      s.accounts = page.accounts;
      s.people = page.people;
      s.items = page.items;
      s.entries = page.entries.map(server => ({ id: server.id, server }));
      if (screen !== "first-sync") s.meta.synced_at = "2026-12-20T00:00:00Z";
      else {
        delete s.meta.synced_at;
        s.meta.cursor = 999;
      }
      // A new customer refused because the name is taken, with a sale on credit that waits for them.
      if (screen === "refused-person") {
        const id = "91910000-0000-4000-8000-0000000000a1",
          income = page.accounts.find(a => a.code === 4010)!.id,
          made = { attempts: 1, created_at: "2026-12-20T00:00:00Z" };
        s.outbox = [
          {
            ...made,
            op_id: "91910000-0000-4000-8000-0000000000b1",
            fn: "save_person",
            status: "rejected",
            args: { p_org: org.id, p: { id, name: "Ahmed Khan", kind: "customer", phone: "0300 7654321" } },
            error: {
              code: "name_taken",
              message: "A customer with this name already exists",
              retryable: false,
            },
          },
          {
            ...made,
            op_id: "91910000-0000-4000-8000-0000000000b2",
            fn: "post_entry",
            status: "queued",
            created_at: "2026-12-20T00:00:01Z",
            args: {
              p_org: org.id,
              p: {
                id: "91910000-0000-4000-8000-0000000000b2",
                kind: "sale",
                date: "2026-12-20",
                memo: "",
                input: { person_id: id, income_account_id: income, amount: 98000 },
              },
            },
          },
        ];
        return;
      }
      // An item whose price and note were changed on two devices.
      if (screen === "crossed-item") {
        const it = page.items[0]!;
        s.outbox = [
          {
            op_id: "91910000-0000-4000-8000-0000000000c1",
            fn: "save_item",
            status: "rejected",
            attempts: 1,
            created_at: "2026-12-20T00:00:00Z",
            was: { sale_price: 1, note: "" },
            args: {
              p_org: org.id,
              p: {
                id: it.id,
                sale_price: it.sale_price + 2500,
                note: "New packing, ask the supplier for the old one",
              },
            },
            error: {
              code: "conflict",
              message: `${it.name} was changed on another device`,
              retryable: false,
            },
          },
        ];
        return;
      }
      // A cash sale the server could not finish: it counts here, marked as not saved yet.
      if (screen === "set-aside") {
        const id = "91910000-0000-4000-8000-0000000000d1";
        s.outbox = [
          {
            op_id: id,
            fn: "post_entry",
            status: "rejected",
            attempts: 5,
            failures: 5,
            unsure: true,
            created_at: "2026-12-20T00:00:00Z",
            args: {
              p_org: org.id,
              p: {
                id,
                kind: "sale",
                date: "2026-12-20",
                memo: "",
                input: {
                  amount: 125000,
                  money_account_id: page.accounts.find(a => a.role === "cash")!.id,
                  income_account_id: page.accounts.find(a => a.code === 4010)!.id,
                },
              },
            },
            error: {
              code: "server",
              message:
                "The server could not save this yet. It is safe on this device and counted here. The app keeps trying by itself",
              retryable: false,
            },
          },
        ];
        persistProjection(s);
        return;
      }
      s.outbox =
        screen === "rejected"
          ? [0, 1].map(n => ({
              op_id: `91910000-0000-4000-8000-00000000000${n}`,
              fn: "post_entry",
              status: "rejected",
              attempts: 1,
              created_at: `2026-12-20T00:00:0${n}Z`,
              args: {
                p: {
                  id: `91910000-0000-4000-8000-00000000000${n}`,
                  kind: n ? "expense" : "sale",
                  date: "2026-09-30",
                  input: {
                    amount: n ? 45000 : 125000,
                    money_account_id: page.accounts.find(a => a.role === "cash")!.id,
                    [n ? "expense_account_id" : "income_account_id"]: page.accounts.find(
                      a => a.code === (n ? 5020 : 4010),
                    )!.id,
                  },
                },
              },
              error: {
                code: "date_locked",
                message: "Books are closed through 30 Sep 2026",
                retryable: false,
              },
            }))
          : [];
    });
  store.close();
  const auth = new Auth(client, current);
  const storage = {
    getItem: () => (hasBusiness && screen !== "offline-first-open" ? org.id : null),
    setItem: () => {},
  };
  const runtime = new DataRuntime(auth, storage);
  const path = [
    "rejected",
    "set-aside",
    "refused-person",
    "crossed-item",
    "first-sync",
    "offline-first-open",
    "first-run",
  ].includes(screen)
    ? "overview"
    : screen;
  requested.delete("screen");
  requested.delete("daily");
  requested.delete("volume");
  requested.delete("books");
  history.replaceState(null, "", `/${path}${requested.size ? `?${requested}` : ""}`);
  return runtime;
}

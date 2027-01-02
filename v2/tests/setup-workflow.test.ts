import "fake-indexeddb/auto";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { fixture, rpc, report, uid, type Fixture } from "./fixture";
import { Auth } from "../src/data/auth";
import { DataRuntime } from "../src/data/runtime";
import { SetupWorkflow } from "../src/app/setup";
let f: Fixture;
beforeAll(async () => {
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  f = await fixture();
});
afterAll(async () => {
  await f?.db.close();
  vi.unstubAllGlobals();
});
async function sandbox({ loseReply = false, loseReconcile = false } = {}) {
  let created = 0,
    didCreate = false,
    failedReconcile = false;
  const session = { user: { id: f.userA } } as Session;
  const client = {
    auth: {
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      getSession: async () => ({ data: { session }, error: null }),
      mfa: {
        getAuthenticatorAssuranceLevel: async () => ({
          data: { currentLevel: "aal1", nextLevel: "aal1" },
          error: null,
        }),
      },
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: async () => {
            if (didCreate && loseReconcile && !failedReconcile) {
              failedReconcile = true;
              return { error: new TypeError("network failed"), status: 0 };
            }
            const rows = await f.db.query<{ organizations: unknown }>(
              "select to_jsonb(o) organizations from public.organizations o join public.members m on m.org_id=o.id where m.user_id=$1 and m.active",
              [f.userA],
            );
            return { data: rows.rows, error: null };
          },
        }),
      }),
    }),
    rpc: (name: string, args: Record<string, unknown>) => {
      const promise = (async () => {
        const data = await rpc(f.db, name, ...Object.values(args));
        if (name === "create_organization") {
          created++;
          didCreate = true;
          if (loseReply && created === 1) return { error: new TypeError("network lost reply"), status: 0 };
        }
        return { data, error: null };
      })();
      return Object.assign(promise, { abortSignal: () => promise });
    },
  } as unknown as SupabaseClient;
  const auth = new Auth(client, session),
    runtime = new DataRuntime(auth);
  await vi.waitFor(() => expect(runtime.workspace$.getSnapshot().orgs).not.toBeNull());
  const cache = new Map<string, string>();
  const storage = {
    getItem: (key: string) => cache.get(key) ?? null,
    setItem: (key: string, value: string) => {
      cache.set(key, value);
    },
    removeItem: (key: string) => {
      cache.delete(key);
    },
  };
  const workflow = new SetupWorkflow(runtime, () => true, storage);
  const input = { name: `Setup ${uid()}`, owner: "Owner", cash: 1500000, bank: 0, bankName: "" };
  return {
    runtime,
    auth,
    workflow,
    input,
    storage,
    created: () => created,
    dispose: () => {
      runtime.dispose();
      auth.dispose();
    },
  };
}
it("double submit creates one business and posts exactly Rs 15,000 cash against capital, with no empty bank entry", async () => {
  const s = await sandbox();
  try {
    const first = s.workflow.run(s.input),
      second = s.workflow.run(s.input);
    expect(first).toBe(second);
    await Promise.all([first, second]);
    const w = s.runtime.workspace$.getSnapshot();
    await w.sync!.run();
    expect(s.created()).toBe(1);
    expect(w.store!.getSnapshot().outbox).toEqual([]);
    const org = w.store!.getSnapshot().meta.orgId;
    const balances = await report(f.db, "account_balances", org, "2099-12-31");
    expect(balances.find(a => a.code === 1000)).toMatchObject({
      debit: 1500000,
      credit: 0,
      balance: 1500000,
    });
    expect(balances.find(a => a.code === 3000)).toMatchObject({
      debit: 0,
      credit: 1500000,
      balance: 1500000,
    });
    expect(balances.find(a => a.code === 1010)?.balance).toBe(0);
    const entries = await f.db.query<{ kind: string; amount: number; date: string }>(
      "select kind,amount,date::text from public.entries where org_id=$1",
      [org],
    );
    expect(entries.rows).toHaveLength(1);
    expect(entries.rows[0]).toMatchObject({
      kind: "opening",
      amount: 1500000,
      date: new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Karachi",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date()),
    });
    // Calling Start again reuses the same financial request identity, even after acknowledgement.
    await s.workflow.run(s.input);
    await w.sync!.run();
    expect((await f.db.query("select id from public.entries where org_id=$1", [org])).rows).toHaveLength(1);
  } finally {
    s.dispose();
  }
});
it.each([false, true])(
  "lost create reply, failed reconciliation=%s, reuses the business on retry",
  async loseReconcile => {
    const s = await sandbox({ loseReply: true, loseReconcile });
    try {
      if (loseReconcile) await expect(s.workflow.run(s.input)).rejects.toThrow();
      const retry = loseReconcile ? new SetupWorkflow(s.runtime, () => true, s.storage) : s.workflow;
      if (loseReconcile) expect(retry.draft()).toEqual(s.input);
      await retry.run(s.input);
      await s.runtime.workspace$.getSnapshot().sync!.run();
      expect(s.created()).toBe(1);
      expect(
        (await f.db.query("select id from public.organizations where name=$1", [s.input.name])).rows,
      ).toHaveLength(1);
      expect(s.runtime.workspace$.getSnapshot().store!.getSnapshot().outbox).toEqual([]);
    } finally {
      s.dispose();
    }
  },
);
it("bank rename uses save_account and exact nonzero opening amounts; offline/invalid amounts create nothing", async () => {
  const s = await sandbox();
  try {
    const offline = new SetupWorkflow(s.runtime, () => false);
    await expect(offline.run(s.input)).rejects.toMatchObject({ code: "network" });
    expect(s.created()).toBe(0);
    await expect(s.workflow.run({ ...s.input, cash: 0.5 })).rejects.toMatchObject({ code: "amount" });
    expect(s.created()).toBe(0);
    await s.workflow.run({ ...s.input, cash: 0, bank: 123456, bankName: "Shop bank" });
    const w = s.runtime.workspace$.getSnapshot();
    await w.sync!.run();
    const balances = await report(f.db, "account_balances", w.store!.getSnapshot().meta.orgId, "2099-12-31");
    expect(balances.find(a => a.code === 1010)).toMatchObject({ name: "Shop bank", balance: 123456 });
    expect(balances.find(a => a.code === 1000)?.balance).toBe(0);
    expect(balances.find(a => a.code === 3000)?.balance).toBe(123456);
  } finally {
    s.dispose();
  }
});

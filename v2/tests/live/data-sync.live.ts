import "fake-indexeddb/auto";
import { beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { mkdirSync, writeFileSync } from "node:fs";
import { execFileSync, spawn } from "node:child_process";
import { resolve } from "node:path";
import { actor, call, client, container, docker, id, localSettings, totp, type LocalSettings } from "./local";
import type { Draft } from "../../src/engine/types";
import type { ServerEntry } from "../../src/data/types";
import { Auth } from "../../src/data/auth";
import { BookStore } from "../../src/data/book-store";
import { openLocalStore } from "../../src/data/store";
import { SupabaseTransport } from "../../src/data/supabase";
import { Sync } from "../../src/data/sync";
import { accountBalances, personBalances, ageing } from "../../src/engine/reports";
import { parseQty } from "../../src/lib/qty";

let settings: LocalSettings, admin: SupabaseClient;
beforeAll(() => {
  settings = localSettings();
  admin = client(settings, settings.service);
});
async function organization(c: SupabaseClient) {
  const org = await call<string>(c, "create_organization", {
    p_name: `Live ${id()}`,
    p_owner_name: "Local owner",
  });
  const balances = await call<{ account_id: string; code: number; role: string | null }[]>(
    c,
    "account_balances",
    { p_org: org, p_to: "2020-12-31" },
  );
  return {
    org,
    cash: balances.find(a => a.role === "cash")!.account_id,
    income: balances.find(a => a.code === 4010)!.account_id,
  };
}
const owner = (cash: string, amount = 100) => ({
  id: id(),
  kind: "owner_in",
  date: "2020-06-15",
  input: { amount, money_account_id: cash },
});

describe("real Docker GoTrue, PostgREST and Postgres", () => {
  it("replays profile writes without overwriting a newer device's profile", async () => {
    const a = await actor(settings, admin),
      b = await a.login(),
      request = { op_id: id(), name: "First profile", photo_path: "first.png" };
    const first = await call(a.client, "save_profile", { p: request });
    await call(b, "save_profile", {
      p: { op_id: id(), name: "Newer profile", photo_path: "new.png" },
    });
    expect(await call(a.client, "save_profile", { p: request })).toEqual(first);
    const current = await a.client
      .from("profiles")
      .select("name,photo_path")
      .eq("user_id", a.userId)
      .single();
    expect(current.data).toEqual({
      name: "Newer profile",
      photo_path: "new.png",
    });
    const changed = await a.client.rpc("save_profile", {
      p: { ...request, name: "Changed payload" },
    });
    expect(changed.error?.hint).toBe("idempotency");
  });
  it("a save that runs out of time is told apart from a lost connection, and works later with the same id", async () => {
    const a = await actor(settings, admin),
      { org, cash } = await organization(a.client),
      transport = new SupabaseTransport(a.client),
      p = owner(cash);
    // Another session holds this business's write lock for longer than the API lets a request run.
    const lock = `select 'held' from private.counters where org_id = '${org}' for update`;
    const holder = spawn("docker", [
      ...["exec", container, "psql", "-U", "postgres", "-d", "postgres", "-Atq"],
      // One -c for each statement, so that psql prints "held" before it starts to wait.
      ...["begin", lock, "select pg_sleep(20)", "commit"].flatMap(sql => ["-c", sql]),
    ]);
    const ended = new Promise(done => holder.once("close", done));
    await new Promise<void>((held, failed) => {
      holder.stdout.once("data", () => held());
      holder.once("close", () => failed(new Error("The lock was not taken")));
    });
    const error = await transport.rpc("post_entry", { p_org: org, p }).catch((e: unknown) => e);
    // Whichever limit the stack reaches first: both mean that the server answered and nothing was saved.
    expect(["server", "busy"]).toContain((error as { code: string }).code);
    await ended;
    const saved = await transport.rpc<ServerEntry>("post_entry", { p_org: org, p });
    expect(saved).toMatchObject({ id: p.id, no: 1 });
  });
  it("enforces tenant RLS, direct-write denial, anonymous RPC grants and verified TOTP at aal1", async () => {
    const a = await actor(settings, admin),
      b = await actor(settings, admin),
      aOrg = await organization(a.client),
      bOrg = await organization(b.client);
    const entry = await call<ServerEntry>(a.client, "post_entry", {
      p_org: aOrg.org,
      p: owner(aOrg.cash),
    });
    for (const table of [
      "accounts",
      "people",
      "items",
      "entries",
      "entry_lines",
      "closings",
      "sync_changes",
      "members",
    ]) {
      const r = await b.client.from(table).select("*").eq("org_id", aOrg.org);
      expect(r.error?.code, table).toBeUndefined();
      expect(r.data, table).toEqual([]);
    }
    const orgs = await b.client.from("organizations").select("*").eq("id", aOrg.org);
    expect(orgs.data).toEqual([]);
    const foreign = await b.client.rpc("post_entry", {
      p_org: aOrg.org,
      p: owner(aOrg.cash),
    });
    expect(foreign.error?.hint).toBe("forbidden");
    const direct = await a.client.from("entries").insert({ ...owner(aOrg.cash), org_id: aOrg.org, no: 9999 });
    expect(direct.error?.code).toBe("42501");
    const update = await a.client.from("entries").update({ memo: "Direct" }).eq("id", entry.id);
    expect(update.error?.code).toBe("42501");
    const master = await a.client
      .from("people")
      .insert({ id: id(), org_id: aOrg.org, name: "Direct", kind: "customer" });
    expect(master.error?.code).toBe("42501");
    const anonymous = client(settings),
      org = aOrg.org;
    const cases: [string, Record<string, unknown>][] = [
      ["create_organization", { p_name: "No", p_owner_name: "No" }],
      ["post_entry", { p_org: org, p: owner(aOrg.cash) }],
      [
        "update_entry",
        {
          p_org: org,
          p: {
            id: entry.id,
            op_id: id(),
            version: entry.edit_version,
            date: entry.date,
            input: entry.input,
          },
        },
      ],
      ["delete_entry", { p_org: org, p_id: entry.id, p_version: entry.edit_version, p_op_id: id() }],
      ["restore_entry", { p_org: org, p_id: entry.id, p_op_id: id() }],
      ["close_books", { p_org: org, p_through: "2020-06-15", p_op_id: id() }],
      ["reopen_books", { p_org: org, p_op_id: id() }],
      ["save_person", { p_org: org, p: { id: id(), name: "No", kind: "customer" } }],
      ["save_account", { p_org: org, p: { id: id(), name: "No", type: "asset" } }],
      [
        "save_item",
        {
          p_org: org,
          p: { id: id(), name: "No", income_account_id: aOrg.income },
        },
      ],
      ["save_organization", { p_org: org, p: { name: "No" } }],
      ["save_profile", { p: { name: "No" } }],
      ["account_balances", { p_org: org, p_to: "2020-06-15" }],
      ["person_balances", { p_org: org, p_to: "2020-06-15" }],
      ["profit_and_loss", { p_org: org, p_from: "2020-01-01", p_to: "2020-06-15" }],
      [
        "ledger",
        {
          p_org: org,
          p_account: aOrg.cash,
          p_person: null,
          p_from: "2020-01-01",
          p_to: "2020-06-15",
        },
      ],
      ["ageing", { p_org: org, p_role: "receivable", p_to: "2020-06-15" }],
      ["stock_on_hand", { p_org: org, p_to: "2020-06-15" }],
      ["stock_card", { p_org: org, p_item: id(), p_from: "2020-01-01", p_to: "2020-06-15" }],
      ["pull_changes", { p_org: org, p_after: 0, p_limit: 500 }],
    ];
    for (const [fn, args] of cases) {
      const r = await anonymous.rpc(fn, args);
      expect(["42501", "PGRST202"], fn).toContain(r.error?.code);
    }
    expect(cases).toHaveLength(20);
    expect(bOrg.org).not.toBe(org);
    const m = await actor(settings, admin),
      mOrg = await organization(m.client),
      auth = new Auth(m.client);
    await auth.ready;
    try {
      const factor = await auth.enrollTotp();
      await auth.verifyTotp(factor.id, totp(factor.secret));
      expect(await auth.needsMfa()).toBe(false);
      const aal1 = await m.login(),
        denied = await aal1.rpc("account_balances", {
          p_org: mOrg.org,
          p_to: "2020-12-31",
        });
      expect(denied.error?.hint).toBe("mfa");
      const hidden = await aal1.from("organizations").select("*");
      expect(hidden.error?.code).toBeUndefined();
      expect(hidden.data).toEqual([]);
    } finally {
      auth.dispose();
    }
  });
  it("serializes 50 parallel posts and 10 same-id retries without gaps, duplicates or imbalance", async () => {
    const a = await actor(settings, admin),
      b = await a.login(),
      { org, cash } = await organization(a.client);
    const results = await Promise.all(
      Array.from({ length: 50 }, (_, i) =>
        call<ServerEntry>(i % 2 ? a.client : b, "post_entry", {
          p_org: org,
          p: owner(cash, i + 1),
        }),
      ),
    );
    expect(results.map(e => e.no).sort((a, b) => a! - b!)).toEqual(
      Array.from({ length: 50 }, (_, i) => i + 1),
    );
    const draft = owner(cash, 501),
      retries = await Promise.all(
        Array.from({ length: 10 }, (_, i) =>
          call<ServerEntry>(i % 2 ? a.client : b, "post_entry", {
            p_org: org,
            p: draft,
          }),
        ),
      );
    expect(new Set(retries.map(e => e.id)).size).toBe(1);
    expect(retries.every(e => e.no === 51)).toBe(true);
    const rows = await a.client
      .from("entries")
      .select("id,lines:entry_lines(debit,credit)")
      .eq("org_id", org);
    expect(rows.error?.code).toBeUndefined();
    expect(rows.data).toHaveLength(51);
    for (const row of rows.data ?? [])
      expect(
        (row.lines as { debit: number; credit: number }[]).reduce(
          (sum, l) => sum + BigInt(l.debit) - BigInt(l.credit),
          0n,
        ),
      ).toBe(0n);
  });
  it("accepts exactly one parallel update from the same edit version", async () => {
    const a = await actor(settings, admin),
      b = await a.login(),
      { org, cash } = await organization(a.client),
      e = await call<ServerEntry>(a.client, "post_entry", {
        p_org: org,
        p: owner(cash),
      });
    const updates = await Promise.all(
      [a.client, b].map((c, i) =>
        c.rpc("update_entry", {
          p_org: org,
          p: {
            id: e.id,
            op_id: id(),
            version: e.edit_version,
            date: e.date,
            memo: "",
            input: { amount: 200 + i, money_account_id: cash },
          },
        }),
      ),
    );
    expect(updates.filter(r => !r.error)).toHaveLength(1);
    expect(updates.find(r => r.error)?.error?.hint).toBe("conflict");
  });
  it("orders a concurrent close and backdated post through the business lock", async () => {
    const a = await actor(settings, admin),
      b = await a.login(),
      { org, cash, income } = await organization(a.client);
    await call(a.client, "post_entry", {
      p_org: org,
      p: {
        id: id(),
        kind: "sale",
        date: "2020-03-10",
        input: {
          amount: 1000,
          income_account_id: income,
          money_account_id: cash,
        },
      },
    });
    const [closed, posted] = await Promise.all([
      a.client.rpc("close_books", {
        p_org: org,
        p_through: "2020-03-31",
        p_op_id: id(),
      }),
      b.rpc("post_entry", {
        p_org: org,
        p: {
          id: id(),
          kind: "sale",
          date: "2020-03-20",
          input: {
            amount: 500,
            income_account_id: income,
            money_account_id: cash,
          },
        },
      }),
    ]);
    expect(closed.error?.code).toBeUndefined();
    if (posted.error) expect(posted.error.hint).toBe("date_locked");
    else expect((posted.data as ServerEntry).no!).toBeLessThan((closed.data as ServerEntry).no!);
    const balances = await call<{ type: string; balance: number }[]>(a.client, "account_balances", {
      p_org: org,
      p_to: "2020-03-31",
    });
    expect(
      balances.filter(r => r.type === "income" || r.type === "expense").every(r => r.balance === 0),
    ).toBe(true);
  });
  it("converges two devices after offline receipt/edit and another device's backdated receipt, and rehearses a full dump/restore", async () => {
    const a = await actor(settings, admin),
      b = await a.login(),
      { org, cash, income } = await organization(a.client);
    const existing = id(),
      created = id();
    await call(a.client, "save_person", {
      p_org: org,
      p: { id: existing, name: "Existing customer", kind: "customer" },
    });
    const item = await call<{ id: string }>(a.client, "save_item", {
      p_org: org,
      p: { id: id(), name: "Restore stock", income_account_id: income },
    });
    await call(a.client, "post_entry", {
      p_org: org,
      p: {
        id: id(),
        kind: "opening",
        date: "2020-01-01",
        input: { item_id: item.id, qty: 2, unit_cost: 1000 },
      },
    });
    const sale = await call<ServerEntry>(a.client, "post_entry", {
      p_org: org,
      p: {
        id: id(),
        kind: "sale",
        date: "2020-02-10",
        input: {
          amount: 50000,
          income_account_id: income,
          person_id: existing,
        },
      },
    });
    const storeA = await openLocalStore(a.userId, org, `live-a-${id()}`),
      storeB = await openLocalStore(a.userId, org, `live-b-${id()}`);
    let onlineA = true;
    const syncA = new Sync(storeA, new SupabaseTransport(a.client), {
        online: () => onlineA,
      }),
      syncB = new Sync(storeB, new SupabaseTransport(b), {
        online: () => true,
      });
    const bookA = new BookStore(
        storeA,
        () => {
          void syncA.run();
        },
        () => onlineA,
      ),
      bookB = new BookStore(
        storeB,
        () => {
          void syncB.run();
        },
        () => true,
      );
    try {
      await Promise.all([syncA.run(), syncB.run()]);
      onlineA = false;
      await bookA.write("save_person", {
        id: created,
        name: "Offline new customer",
        kind: "customer",
      });
      for (let n = 0; n < 20; n++) {
        const draft: Draft =
          n === 0
            ? {
                id: id(),
                kind: "receive",
                date: "2020-02-01",
                input: {
                  amount: 6000,
                  money_account_id: cash,
                  person_id: existing,
                },
              }
            : {
                id: id(),
                kind: "sale",
                date: `2020-02-${String(11 + (n % 15)).padStart(2, "0")}`,
                input: {
                  amount: 1000 + n,
                  income_account_id: income,
                  person_id: n === 19 ? created : existing,
                },
              };
        await bookA.post(draft);
        if (n === 0) {
          // Queue the edit after our receipt has provisionally re-derived S.
          expect(bookA.getSnapshot()!.entries.get(sale.id)?.edit_version).toBe(sale.edit_version);
          await bookA.update(sale.id, {
            date: sale.date,
            memo: "Offline sale edit",
            input: { amount: 55000, income_account_id: income, person_id: existing },
          });
          const queued = storeA.getSnapshot().outbox.find(i => i.fn === "update_entry")!;
          expect((queued.args.p as { version: number }).version).toBe(sale.edit_version);
        }
      }
      expect(storeA.getSnapshot().outbox).toHaveLength(22);
      for (let n = 0; n < 5; n++) {
        await bookB.post({
          id: id(),
          kind: n === 0 ? "receive" : "sale",
          date: n === 0 ? "2020-01-31" : "2020-02-15",
          input:
            n === 0
              ? { amount: 2000, money_account_id: cash, person_id: existing }
              : { amount: 2000 + n, income_account_id: income, person_id: existing },
        });
        await syncB.run();
      }
      expect(storeB.getSnapshot().outbox).toEqual([]);
      const rederived = bookB.getSnapshot()!.entries.get(sale.id)!;
      expect(rederived.version).toBeGreaterThan(sale.version);
      expect(rederived.edit_version).toBe(sale.edit_version);
      expect(storeA.getSnapshot().outbox).toHaveLength(22);
      onlineA = true;
      await syncA.run();
      await syncB.run();
      await syncA.run();
      expect(storeA.getSnapshot().outbox).toEqual([]);
      expect(storeB.getSnapshot().outbox).toEqual([]);
      const server = await a.client.from("entries").select("*,lines:entry_lines(*)").eq("org_id", org);
      if (server.error) throw new Error(`Server entry read failed: ${server.error.code}`);
      const lineKey = (
        entry: string,
        l: {
          account_id: string;
          person_id: string | null;
          item_id: string | null;
          qtyMilli: number | null;
          debit: number;
          credit: number;
        },
      ) => JSON.stringify([entry, l.account_id, l.person_id, l.item_id, l.qtyMilli, l.debit, l.credit]);
      const serverLines = (server.data as ServerEntry[])
        .flatMap(e =>
          e.lines.map(l =>
            lineKey(e.id, {
              ...l,
              qtyMilli: l.qty === null ? null : parseQty(String(l.qty)),
            }),
          ),
        )
        .sort();
      for (const book of [bookA.getSnapshot()!, bookB.getSnapshot()!]) {
        expect(book.entries.get(sale.id)?.amount).toBe(55000);
        expect(book.entries.get(sale.id)?.memo).toBe("Offline sale edit");
        expect(book.entries.get(sale.id)?.edit_version).toBe(sale.edit_version + 1);
        expect([...book.lines].flatMap(([entry, lines]) => lines.map(l => lineKey(entry, l))).sort()).toEqual(
          serverLines,
        );
        expect(accountBalances(book, "2020-12-31")).toEqual(
          await call(a.client, "account_balances", {
            p_org: org,
            p_to: "2020-12-31",
          }),
        );
        expect(personBalances(book, "2020-12-31")).toEqual(
          await call(a.client, "person_balances", {
            p_org: org,
            p_to: "2020-12-31",
          }),
        );
        for (const role of ["receivable", "payable"])
          expect(ageing(book, role, "2020-12-31")).toEqual(
            await call(a.client, "ageing", {
              p_org: org,
              p_role: role,
              p_to: "2020-12-31",
            }),
          );
      }
      const sql = `set role authenticated; set request.jwt.claim.sub='${a.userId}'; set request.jwt.claims='${JSON.stringify({ sub: a.userId, role: "authenticated", aal: "aal1" })}';
        select jsonb_build_object(
          'accounts',(select jsonb_agg(to_jsonb(r)) from public.account_balances('${org}','2020-12-31') r),
          'people',(select jsonb_agg(to_jsonb(r)) from public.person_balances('${org}','2020-12-31') r),
          'profit',(select jsonb_agg(to_jsonb(r)) from public.profit_and_loss('${org}','2020-01-01','2020-12-31') r),
          'ledger',(select jsonb_agg(to_jsonb(r)) from public.ledger('${org}','${cash}',null,'2020-02-01','2020-12-31') r),
          'receivable_ageing',(select jsonb_agg(to_jsonb(r)) from public.ageing('${org}','receivable','2020-12-31') r),
          'payable_ageing',(select jsonb_agg(to_jsonb(r)) from public.ageing('${org}','payable','2020-12-31') r),
          'stock',(select jsonb_agg(to_jsonb(r)) from public.stock_on_hand('${org}','2020-12-31') r),
          'stock_card',(select jsonb_agg(to_jsonb(r)) from public.stock_card('${org}','${item.id}','2020-01-01','2020-12-31') r));`;
      const reports = (database: string) =>
        docker(["psql", "-U", "postgres", "-d", database, "-v", "ON_ERROR_STOP=1", "-Atq"], sql).trim();
      const before = reports("postgres"),
        dumpPath = "/tmp/shop-pro-v2-live.dump",
        restored = `shop_pro_v2_restore_${Date.now()}`;
      const startDump = performance.now();
      docker(["pg_dump", "-U", "supabase_admin", "-d", "postgres", "-Fc", "-f", dumpPath]);
      const dumpMs = performance.now() - startDump;
      docker(["createdb", "-U", "supabase_admin", "-T", "template0", restored]);
      // This is a fresh database: a cleanup pass would DROP POLICY on tables
      // that do not exist. Preserve all owners, grants and RLS from the dump.
      const startRestore = performance.now();
      docker(["pg_restore", "-U", "supabase_admin", "-d", restored, "--exit-on-error", dumpPath]);
      const restoreMs = performance.now() - startRestore;
      expect(reports(restored)).toBe(before);
      mkdirSync(".artifacts", { recursive: true });
      execFileSync("docker", ["cp", `${container}:${dumpPath}`, resolve(".artifacts/local-live.dump")], {
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      });
      const evidence = {
        dumpMs: Math.round(dumpMs),
        restoreMs: Math.round(restoreMs),
        database: restored,
        offlineEntries: 20,
        onlineEntries: 5,
        offlineEdits: 1,
        editSucceeded: true,
        reportsIdentical: true,
      };
      writeFileSync(".artifacts/restore-timings.json", JSON.stringify(evidence, null, 2));
      console.info(`Restore rehearsal: ${JSON.stringify(evidence)}`);
    } finally {
      syncA.stop();
      syncB.stop();
      bookA.dispose();
      bookB.dispose();
      storeA.close();
      storeB.close();
    }
  });
});

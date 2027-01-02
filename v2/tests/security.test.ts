import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DAY, fixture, rpc, report, uid, type Fixture } from "./fixture";
import { signIn } from "./setup";

describe("RPC and table security", () => {
  let f: Fixture;
  beforeAll(async () => {
    f = await fixture();
  });
  afterAll(async () => {
    await f?.db.close();
  });
  it("isolates all tenant tables and every organization RPC from user B", async () => {
    await f.post("owner_in", { amount: 10, money_account_id: f.byRole.cash });
    await signIn(f.db, f.userB);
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
      expect((await f.db.query(`select * from public.${table} where org_id=$1`, [f.org])).rows).toEqual([]);
    }
    expect((await f.db.query("select * from public.organizations where id=$1", [f.org])).rows).toEqual([]);
    expect((await f.db.query("select * from public.profiles where user_id=$1", [f.userA])).rows).toEqual([]);
    const calls: [string, unknown[]][] = [
      [
        "post_entry",
        [{ id: uid(), kind: "owner_in", date: DAY, input: { amount: 1, money_account_id: f.byRole.cash } }],
      ],
      ["update_entry", [{ id: uid(), op_id: uid(), version: 1, date: DAY, input: {} }]],
      ["delete_entry", [uid(), 1, uid()]],
      ["restore_entry", [uid(), uid()]],
      ["close_books", [DAY, uid()]],
      ["reopen_books", [uid()]],
      ["save_person", [{ id: uid(), name: "Intruder", kind: "customer" }]],
      ["save_account", [{ id: uid(), name: "Intruder", type: "asset" }]],
      ["save_item", [{ id: uid(), name: "Intruder", income_account_id: f.byCode[4010] }]],
      ["save_organization", [{ name: "Intruder" }]],
      ["account_balances", [DAY]],
      ["person_balances", [DAY]],
      ["profit_and_loss", [DAY, DAY]],
      ["ledger", [null, f.people.customer, DAY, DAY]],
      ["ageing", ["receivable", DAY]],
      ["stock_on_hand", [DAY]],
      ["stock_card", [f.item, DAY, DAY]],
      ["pull_changes", [0, 500]],
    ];
    for (const [name, args] of calls)
      await expect(rpc(f.db, name, f.org, ...args)).rejects.toMatchObject({ hint: "forbidden" });
    await signIn(f.db, f.userA);
  });
  it("rejects cross-tenant account, person and item references on authorized org calls", async () => {
    await expect(f.post("owner_in", { amount: 1, money_account_id: f.foreignCash })).rejects.toMatchObject({
      hint: "money_account",
    });
    await expect(
      f.post("sale", { amount: 1, income_account_id: f.byCode[4010], person_id: f.foreignPerson.id }),
    ).rejects.toMatchObject({ hint: "person" });
    await expect(
      f.post("purchase", {
        items: [{ item_id: f.foreignItem.id, qty: 1, unit_cost: 1 }],
        money_account_id: f.byRole.cash,
      }),
    ).rejects.toMatchObject({ hint: "item" });
    await expect(
      rpc(f.db, "save_item", f.org, {
        id: uid(),
        name: "Cross tenant",
        income_account_id: f.foreignItem.income_account_id,
      }),
    ).rejects.toMatchObject({ hint: "account" });
    await expect(
      rpc(f.db, "update_entry", f.org, { id: uid(), op_id: uid(), version: 1, date: DAY, input: {} }),
    ).rejects.toMatchObject({ hint: "not_found" });
    await expect(report(f.db, "ledger", f.org, f.foreignCash, null, DAY, DAY)).rejects.toMatchObject({
      hint: "account",
    });
    await expect(report(f.db, "stock_card", f.org, f.foreignItem.id, DAY, DAY)).rejects.toMatchObject({
      hint: "item",
    });
  });
  it("verified factors require aal2 for writes, reads and organization/profile saves", async () => {
    await f.db.exec("reset role");
    await f.db.query(`insert into auth.mfa_factors values ($1,'verified')`, [f.userA]);
    await signIn(f.db, f.userA, "aal1");
    await expect(f.post("owner_in", { amount: 1, money_account_id: f.byRole.cash })).rejects.toMatchObject({
      hint: "mfa",
    });
    await expect(report(f.db, "account_balances", f.org, DAY)).rejects.toMatchObject({ hint: "mfa" });
    await expect(rpc(f.db, "pull_changes", f.org, 0)).rejects.toMatchObject({ hint: "mfa" });
    await expect(rpc(f.db, "create_organization", "No MFA", "Owner")).rejects.toMatchObject({ hint: "mfa" });
    await expect(rpc(f.db, "save_profile", { name: "Owner" })).rejects.toMatchObject({ hint: "mfa" });
    for (const table of [
      "organizations",
      "accounts",
      "people",
      "items",
      "entries",
      "entry_lines",
      "closings",
      "sync_changes",
      "members",
      "profiles",
    ]) {
      expect((await f.db.query(`select * from public.${table}`)).rows).toEqual([]);
    }
    await signIn(f.db, f.userA, "aal2");
    expect((await report(f.db, "account_balances", f.org, DAY)).length).toBe(22);
    await f.post("owner_in", { amount: 1, money_account_id: f.byRole.cash });
  });
  it("requires sign-in even when the SQL role is authenticated", async () => {
    await f.db.query(`select set_config('request.jwt.claim.sub','',false)`);
    await expect(rpc(f.db, "pull_changes", f.org, 0)).rejects.toMatchObject({
      hint: "auth",
      message: "Sign in first",
    });
    await expect(rpc(f.db, "create_organization", "Unsigned", "Owner")).rejects.toMatchObject({
      hint: "auth",
    });
    await signIn(f.db, f.userA, "aal2");
  });
  it("denies direct master/financial writes and execution of new private helpers", async () => {
    await expect(
      f.db.query(`insert into public.entries (id,org_id,no,date,kind) values ($1,$2,1000,$3,'owner_in')`, [
        uid(),
        f.org,
        DAY,
      ]),
    ).rejects.toMatchObject({ code: "42501" });
    for (const table of ["organizations", "accounts", "people", "items", "bills", "entries", "entry_lines"]) {
      await expect(f.db.exec(`delete from public.${table}`)).rejects.toMatchObject({ code: "42501" });
    }
    const helpers = (
      await f.db.query<{
        name: string;
        allowed: boolean;
      }>(`select p.proname name, has_function_privilege('authenticated',p.oid,'execute') allowed
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname not in ('my_orgs','mfa_ok')`)
    ).rows;
    expect(helpers.length).toBeGreaterThan(20);
    expect(helpers.every(h => !h.allowed)).toBe(true);
    await expect(f.db.query("select private.begin_write($1)", [f.org])).rejects.toMatchObject({
      code: "42501",
    });
  });
  it("all public RPCs use empty search paths, definer rights, explicit grants, stable reports; anon has none", async () => {
    const functions = (
      await f.db
        .query<any>(`select p.oid::regprocedure::text signature,p.proname name,p.prosecdef definer,p.proconfig config,p.provolatile volatility,
      has_function_privilege('anon',p.oid,'execute') anon_execute,has_function_privilege('authenticated',p.oid,'execute') member_execute
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'`)
    ).rows;
    expect(functions).toHaveLength(21);
    for (const fn of functions) {
      expect(fn.definer).toBe(true);
      expect(fn.config).toEqual(['search_path=""']);
      expect(fn.anon_execute).toBe(false);
      expect(fn.member_execute).toBe(true);
      if (
        [
          "account_balances",
          "person_balances",
          "profit_and_loss",
          "ledger",
          "ageing",
          "stock_on_hand",
          "stock_card",
          "pull_changes",
        ].includes(fn.name)
      )
        expect(fn.volatility).toBe("s");
    }
    await f.db.exec("reset role; set role anon");
    await expect(rpc(f.db, "pull_changes", f.org, 0)).rejects.toMatchObject({ code: "42501" });
    await expect(rpc(f.db, "create_organization", "Anonymous", "Owner")).rejects.toMatchObject({
      code: "42501",
    });
    await expect(f.db.exec("select * from public.entries")).rejects.toMatchObject({ code: "42501" });
    await signIn(f.db, f.userA, "aal2");
  });
  it("inactive members lose access; staff cannot change business settings or another profile", async () => {
    await f.db.exec("reset role");
    await f.db.query(`update public.members set active=false where org_id=$1 and user_id=$2`, [
      f.org,
      f.userA,
    ]);
    await signIn(f.db, f.userA, "aal2");
    await expect(rpc(f.db, "pull_changes", f.org, 0)).rejects.toMatchObject({ hint: "forbidden" });
    await f.db.exec("reset role");
    await f.db.query(`update public.members set active=true,role='staff' where org_id=$1 and user_id=$2`, [
      f.org,
      f.userA,
    ]);
    await signIn(f.db, f.userA, "aal2");
    await expect(rpc(f.db, "save_organization", f.org, { name: "Staff rename" })).rejects.toMatchObject({
      hint: "forbidden",
    });
    const profile = await rpc(f.db, "save_profile", { user_id: f.userB, name: "Only A" });
    expect(profile.user_id).toBe(f.userA);
    expect((await f.db.query("select * from public.profiles where user_id=$1", [f.userB])).rows).toEqual([]);
    await f.db.exec("reset role");
    await f.db.query(`update public.members set role='owner' where org_id=$1 and user_id=$2`, [
      f.org,
      f.userA,
    ]);
    await signIn(f.db, f.userA, "aal2");
  });
});

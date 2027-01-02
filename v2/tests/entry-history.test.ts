import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixture, rpc, uid, type Fixture } from "./fixture";
import { signIn } from "./setup";

// Audit F-003: every create, edit, delete and restore is kept with who did it and the entry
// with its journal lines before and after. Amounts are exact paisa.
describe("entry history (database)", () => {
  let f: Fixture;
  type Row = { action: string; actor: string | null; before: any; after: any };
  const history = async (id: string) =>
    (
      await f.db.query<Row>(
        "select action, actor, before, after from public.entry_history where entry_id = $1 order by id",
        [id],
      )
    ).rows;
  const sums = (snapshot: any) =>
    snapshot.lines
      .map((l: any) => [Number(l.debit), Number(l.credit)])
      .sort((a: number[], b: number[]) => b[0]! - a[0]!);
  beforeAll(async () => {
    f = await fixture();
  });
  afterAll(async () => {
    await f?.db.close();
  });

  it("records create, edit, delete and restore with the actor and the lines before and after", async () => {
    const e = await f.post("sale", {
      amount: 50000,
      income_account_id: f.byCode[4010],
      money_account_id: f.byRole.cash,
    });
    await f.edit(e, {
      input: { amount: 60000, income_account_id: f.byCode[4010], money_account_id: f.byRole.cash },
      memo: "Bill 7",
    });
    const current = await f.get(e.id);
    await rpc(f.db, "delete_entry", f.org, e.id, current.edit_version, uid());
    await rpc(f.db, "restore_entry", f.org, e.id, uid());
    const rows = await history(e.id);
    expect(rows.map(r => r.action)).toEqual(["create", "edit", "delete", "restore"]);
    expect(rows.every(r => r.actor === f.userA)).toBe(true);
    expect(rows[0]!.before).toBeNull();
    expect(Number(rows[0]!.after.amount)).toBe(50000);
    expect(sums(rows[1]!.before)).toEqual([
      [50000, 0],
      [0, 50000],
    ]);
    expect(Number(rows[1]!.after.amount)).toBe(60000);
    expect(rows[1]!.after.memo).toBe("Bill 7");
    expect(sums(rows[1]!.after)).toEqual([
      [60000, 0],
      [0, 60000],
    ]);
    expect(rows[2]!.after.deleted_at).not.toBeNull();
    expect(rows[2]!.after.lines).toEqual([]);
    expect(rows[3]!.after.deleted_at).toBeNull();
    expect(sums(rows[3]!.after)).toEqual([
      [60000, 0],
      [0, 60000],
    ]);
  });

  it("a retried request is recorded once, and re-derived entries add no rows", async () => {
    const early = await f.post(
      "sale",
      { amount: 1000, income_account_id: f.byCode[4010], money_account_id: f.byRole.cash },
      "2020-02-01",
    );
    const later = await f.post(
      "sale",
      { amount: 300, income_account_id: f.byCode[4010], money_account_id: f.byRole.cash },
      "2020-02-02",
    );
    const op = uid(),
      current = await f.get(early.id);
    const request = {
      id: early.id,
      op_id: op,
      version: current.edit_version,
      date: current.date,
      memo: "",
      input: { amount: 1200, income_account_id: f.byCode[4010], money_account_id: f.byRole.cash },
    };
    await rpc(f.db, "update_entry", f.org, request);
    await rpc(f.db, "update_entry", f.org, request);
    expect((await history(early.id)).map(r => r.action)).toEqual(["create", "edit"]);
    expect((await history(later.id)).map(r => r.action)).toEqual(["create"]);
  });

  it("another business cannot read it, and nobody can write, change or delete it", async () => {
    const e = await f.post("sale", {
      amount: 700,
      income_account_id: f.byCode[4010],
      money_account_id: f.byRole.cash,
    });
    await signIn(f.db, f.userB);
    expect(
      (await f.db.query("select count(*)::int as n from public.entry_history where org_id = $1", [f.org]))
        .rows[0],
    ).toEqual({ n: 0 });
    await signIn(f.db, f.userA);
    expect((await history(e.id)).length).toBe(1);
    await expect(
      f.db.query("insert into public.entry_history (org_id, entry_id, action) values ($1, $2, 'edit')", [
        f.org,
        e.id,
      ]),
    ).rejects.toThrow(/permission denied/);
    await expect(
      f.db.query("update public.entry_history set actor = null where entry_id = $1", [e.id]),
    ).rejects.toThrow(/permission denied/);
    await expect(f.db.query("delete from public.entry_history where entry_id = $1", [e.id])).rejects.toThrow(
      /permission denied/,
    );
    // Even the table owner cannot rewrite a finished record.
    await f.db.exec("reset role;");
    await expect(
      f.db.query("update public.entry_history set actor = null where entry_id = $1", [e.id]),
    ).rejects.toThrow(/cannot be changed/);
    await expect(f.db.query("delete from public.entry_history where entry_id = $1", [e.id])).rejects.toThrow(
      /cannot be changed/,
    );
    await signIn(f.db, f.userA);
  });
});

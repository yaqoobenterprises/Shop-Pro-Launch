import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixture, rpc, uid, type Fixture } from "./fixture";
import { signIn } from "./setup";

describe("monthly bills", () => {
  let f: Fixture;
  beforeAll(async () => {
    f = await fixture();
  });
  afterAll(async () => {
    await f?.db.close();
  });
  const rent = () => ({
    id: uid(),
    name: "Shop rent",
    expense_account_id: f.byCode[5020],
    person_id: f.people.supplier,
    amount: 1000000,
    due_day: 1,
    starts_on: "2026-12-01",
  });

  it("saves a fixed bill with a known future amount, and a bill whose amount changes every month", async () => {
    const b = await rpc(f.db, "save_bill", f.org, {
      ...rent(),
      next_amount: 1200000,
      next_from: "2027-01-01",
    });
    expect(b).toMatchObject({
      name: "Shop rent",
      amount: 1000000,
      due_day: 1,
      starts_on: "2026-12-01",
      next_amount: 1200000,
      next_from: "2027-01-01",
      version: 1,
    });
    const power = await rpc(f.db, "save_bill", f.org, {
      id: uid(),
      name: "Electricity",
      expense_account_id: f.byCode[5040],
      person_id: null,
      amount: null,
      due_day: 15,
      starts_on: "2026-12-01",
    });
    expect(power).toMatchObject({ amount: null, person_id: null, next_amount: null, next_from: null });
    // A partial update keeps the rest; saving the same values again changes nothing.
    const moved = await rpc(f.db, "save_bill", f.org, { id: power.id, due_day: 20 });
    expect(moved).toMatchObject({ due_day: 20, name: "Electricity", version: 2 });
    expect(await rpc(f.db, "save_bill", f.org, { id: power.id, due_day: 20 })).toEqual(moved);
  });

  it("rejects bad days, months, amounts, accounts and people with plain messages", async () => {
    const bad: [Record<string, unknown>, string][] = [
      [{ due_day: 0 }, "Choose a day from 1 to 28"],
      [{ due_day: 29 }, "Choose a day from 1 to 28"],
      [{ due_day: 1.5 }, "Choose a day from 1 to 28"],
      [{ starts_on: "2026-12-05" }, "Choose a month"],
      [{ starts_on: "2026-13-01" }, "Choose a month"],
      [{ starts_on: "soon" }, "Choose a month"],
      [{ amount: 0 }, "Enter an amount"],
      [{ amount: 10.5 }, "Enter an amount"],
      [{ expense_account_id: f.byCode[4010] }, "Choose an account"],
      [{ expense_account_id: f.byRole.cogs }, "Choose an account"],
      [{ person_id: f.people.customer }, "Choose a supplier"],
      [{ person_id: (f.foreignPerson as { id: string }).id }, "Choose a supplier"],
      [{ name: " " }, "Check the name"],
      [{ amount: null, next_amount: 1, next_from: "2027-01-01" }, "Only a fixed amount can change on a date"],
      [{ next_amount: 1, next_from: "2026-12-01" }, "The new amount starts after the first month"],
      [{ next_amount: 0, next_from: "2027-01-01" }, "Enter the new amount"],
    ];
    for (const [change, message] of bad)
      await expect(
        rpc(f.db, "save_bill", f.org, { ...rent(), name: `Bill ${uid()}`, ...change }),
      ).rejects.toMatchObject({ message });
    await rpc(f.db, "save_bill", f.org, { ...rent(), name: "Internet" });
    await expect(rpc(f.db, "save_bill", f.org, { ...rent(), name: "INTERNET" })).rejects.toMatchObject({
      hint: "name_taken",
    });
  });

  it("is idempotent by op_id, syncs through pull_changes, and stays inside its business", async () => {
    const op = uid(),
      p = { ...rent(), name: "Water", op_id: op };
    const first = await rpc(f.db, "save_bill", f.org, p);
    expect(await rpc(f.db, "save_bill", f.org, p)).toEqual(first);
    const page = await rpc(f.db, "pull_changes", f.org, 0, 1000);
    expect(page.bills.map((b: { id: string }) => b.id)).toContain(first.id);
    expect(page.bills.every((b: { org_id: string }) => b.org_id === f.org)).toBe(true);
    // Archiving frees the name for a new bill.
    await rpc(f.db, "save_bill", f.org, { id: first.id, archived: true });
    await rpc(f.db, "save_bill", f.org, { ...rent(), name: "Water" });
    await expect(
      rpc(f.db, "save_bill", f.orgB, { ...rent(), expense_account_id: f.byCode[5020] }),
    ).rejects.toMatchObject({ hint: "forbidden" });
    await expect(
      f.db.query(
        "insert into public.bills (id, org_id, name, expense_account_id, due_day, starts_on) values ($1, $2, 'x', $3, 1, '2026-12-01')",
        [uid(), f.org, f.byCode[5020]],
      ),
    ).rejects.toThrow();
  });

  it("recording a bill is an ordinary expense that keeps the bill and month in its input", async () => {
    const b = await rpc(f.db, "save_bill", f.org, { ...rent(), name: "Rent record" });
    const e = await f.post(
      "expense",
      {
        amount: 1000000,
        expense_account_id: f.byCode[5020],
        person_id: f.people.supplier,
        money_account_id: null,
        bill_id: b.id,
        bill_month: "2026-12",
      },
      "2026-12-01",
    );
    expect(e.input).toMatchObject({ bill_id: b.id, bill_month: "2026-12" });
    expect(await f.lines(e.id)).toEqual([
      [2100, 0, 1000000, f.people.supplier, null, null],
      [5020, 1000000, 0, null, null, null],
    ]);
  });

  it("other members' sign-in rules still apply", async () => {
    await signIn(f.db, f.userB);
    await expect(rpc(f.db, "save_bill", f.org, rent())).rejects.toMatchObject({ hint: "forbidden" });
    await signIn(f.db, f.userA);
  });
});

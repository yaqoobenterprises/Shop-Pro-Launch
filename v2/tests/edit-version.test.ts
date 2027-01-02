import { afterAll, beforeAll, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fixture, rpc, uid, type Fixture } from "./fixture";
import { signIn } from "./setup";
import { Book } from "../src/engine/book";
import { engineRows } from "./engine-fixture";

let f: Fixture;
beforeAll(async () => {
  f = await fixture();
});
afterAll(async () => {
  await f?.db.close();
});

it("re-derivation preserves edit versions, while edits, deletes and restores invalidate stale writers", async () => {
  const person = await rpc(f.db, "save_person", f.org, {
    id: uid(),
    name: "Edit counter customer",
    kind: "customer",
  });
  const input = { amount: 10000, income_account_id: f.byCode[4010], person_id: person.id };
  const sale = await f.post("sale", input, "2020-02-10");
  const book = new Book(await engineRows(f, true, true), { today: "2020-12-31" });
  const receipt = await f.post(
    "receive",
    {
      amount: 3000,
      money_account_id: f.byRole.cash,
      person_id: person.id,
    },
    "2020-02-01",
  );
  book.post({ ...receipt, input: receipt.input });
  const derived = await f.get(sale.id);
  expect(derived.version).toBeGreaterThan(sale.version);
  expect(derived.edit_version).toBe(sale.edit_version);
  expect(await f.lines(sale.id)).toContainEqual([2150, 3000, 0, person.id, null, null]);
  expect(book.entries.get(sale.id)?.edit_version).toBe(sale.edit_version);

  const request = {
    id: sale.id,
    op_id: uid(),
    version: sale.edit_version,
    date: "2020-02-10",
    memo: "Edited",
    input: { ...input, amount: 12000 },
  };
  const edited = await rpc(f.db, "update_entry", f.org, request);
  expect(edited.edit_version).toBe(sale.edit_version + 1);
  expect(book.update(sale.id, { ...request }).edit_version).toBe(edited.edit_version);
  expect(await rpc(f.db, "update_entry", f.org, request)).toEqual(edited);
  await expect(rpc(f.db, "update_entry", f.org, { ...request, op_id: uid() })).rejects.toMatchObject({
    hint: "conflict",
  });
  expect(() => book.update(sale.id, { version: sale.edit_version })).toThrow("Changed on another device");
  await expect(rpc(f.db, "delete_entry", f.org, sale.id, sale.edit_version, uid())).rejects.toMatchObject({
    hint: "conflict",
  });
  expect((await f.get(sale.id)).edit_version).toBe(edited.edit_version);

  // Another backdated receipt changes only the sync version before deletion.
  await f.post(
    "receive",
    { amount: 1000, money_account_id: f.byRole.cash, person_id: person.id },
    "2020-02-02",
  );
  expect((await f.get(sale.id)).version).toBeGreaterThan(edited.version);
  expect((await f.get(sale.id)).edit_version).toBe(edited.edit_version);
  const deleteOp = uid();
  const deleted = await rpc(f.db, "delete_entry", f.org, sale.id, edited.edit_version, deleteOp);
  expect(deleted.edit_version).toBe(edited.edit_version + 1);
  expect(deleted.lines).toEqual([]);
  expect(await rpc(f.db, "delete_entry", f.org, sale.id, edited.edit_version, deleteOp)).toEqual(deleted);
  const restoreOp = uid();
  const restored = await rpc(f.db, "restore_entry", f.org, sale.id, restoreOp);
  expect(restored.edit_version).toBe(deleted.edit_version + 1);
  expect(await rpc(f.db, "restore_entry", f.org, sale.id, restoreOp)).toEqual(restored);
  await expect(rpc(f.db, "delete_entry", f.org, sale.id, edited.edit_version, uid())).rejects.toMatchObject({
    hint: "conflict",
  });
  await expect(
    rpc(f.db, "update_entry", f.org, {
      ...request,
      version: restored.edit_version,
      op_id: uid(),
      input: { ...input, amount: 0 },
    }),
  ).rejects.toMatchObject({ hint: "amount" });
  expect((await f.get(sale.id)).edit_version).toBe(restored.edit_version);
  const final = await rpc(f.db, "delete_entry", f.org, sale.id, restored.edit_version, uid());
  expect(final.edit_version).toBe(restored.edit_version + 1);
});

it("adds edit version 1 to existing active and deleted entries without changing sync versions or lines", async () => {
  const old = await fixture("20261220064236_profile_replay.sql");
  try {
    const active = await old.post("owner_in", { amount: 123, money_account_id: old.byRole.cash });
    const deleted = await old.post("owner_in", { amount: 456, money_account_id: old.byRole.cash });
    await rpc(old.db, "delete_entry", old.org, deleted.id, deleted.version, uid());
    const before = [await old.get(active.id), await old.get(deleted.id)];
    const lines = await old.lines(active.id);
    await old.db.exec("reset role");
    await old.db.exec(
      readFileSync(
        new URL("../supabase/migrations/20261220070000_edit_version.sql", import.meta.url),
        "utf8",
      ),
    );
    await signIn(old.db, old.userA);
    for (const row of before) expect(await old.get(row.id)).toEqual({ ...row, edit_version: 1 });
    expect(await old.lines(active.id)).toEqual(lines);
  } finally {
    await old.db.close();
  }
});

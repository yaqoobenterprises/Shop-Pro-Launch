import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DAY, fixture, rpc, report, uid, type Fixture } from "./fixture";

describe("master data validation and archive boundaries", () => {
  let f: Fixture;
  beforeAll(async () => {
    f = await fixture();
  });
  afterAll(async () => {
    await f?.db.close();
  });
  it("organization creates the exact chart, defaults, owner, counter and profile", async () => {
    const expected = [
      [1000, "Cash in hand", "asset", "cash", "dr", null, true],
      [1010, "Bank account", "asset", "bank", "dr", null, false],
      [1100, "Receivables", "asset", "receivable", "dr", "customer", true],
      [1150, "Supplier advances", "asset", "supplier_advance", "dr", "supplier", true],
      [1200, "Inventory", "asset", "inventory", "dr", null, true],
      [2100, "Payables", "liability", "payable", "cr", "supplier", true],
      [2150, "Customer advances", "liability", "customer_advance", "cr", "customer", true],
      [2200, "Loans", "liability", "loan", "cr", "lender", true],
      [3000, "Owner's capital", "equity", "capital", "cr", null, true],
      [3100, "Owner's drawings", "equity", "drawings", "dr", null, true],
      [3200, "Profit account", "equity", "profit", "cr", null, true],
      [4010, "Sales", "income", null, "cr", null, false],
      [4020, "Service income", "income", null, "cr", null, false],
      [4900, "Other income", "income", null, "cr", null, false],
      [5000, "Cost of goods sold", "expense", "cogs", "dr", null, true],
      [5010, "Purchases", "expense", null, "dr", null, false],
      [5020, "Rent", "expense", null, "dr", null, false],
      [5030, "Salaries & wages", "expense", null, "dr", null, false],
      [5040, "Electricity & utilities", "expense", null, "dr", null, false],
      [5050, "Transport", "expense", null, "dr", null, false],
      [5060, "Repairs & maintenance", "expense", null, "dr", null, false],
      [5900, "Other expenses", "expense", null, "dr", null, false],
    ];
    const rows = (
      await f.db.query<any>("select * from public.accounts where org_id=$1 order by code", [f.org])
    ).rows;
    expect(rows.map(a => [a.code, a.name, a.type, a.role, a.normal, a.control, a.is_system])).toEqual(
      expected,
    );
    const org = (await f.db.query<any>("select * from public.organizations where id=$1", [f.org])).rows[0];
    expect([org.currency, org.timezone, org.fy_start_month, org.lock_date]).toEqual([
      "PKR",
      "Asia/Karachi",
      7,
      null,
    ]);
    expect(
      (await f.db.query<any>("select role,active from public.members where org_id=$1", [f.org])).rows,
    ).toEqual([{ role: "owner", active: true }]);
    expect(
      (await f.db.query<any>("select name from public.profiles where user_id=$1", [f.userA])).rows,
    ).toEqual([{ name: "Owner A" }]);
    const first = await f.post("owner_in", { amount: 1, money_account_id: f.byRole.cash });
    expect(first.no).toBe(1);
    await expect(rpc(f.db, "create_organization", " ", "Owner")).rejects.toMatchObject({ hint: "invalid" });
    await expect(rpc(f.db, "create_organization", "Business", "x".repeat(61))).rejects.toMatchObject({
      hint: "invalid",
    });
  });
  it("person name validation, per-kind uniqueness, partial updates, and idempotent no-op saves", async () => {
    for (const name of ["", " ", "x".repeat(61)])
      await expect(
        rpc(f.db, "save_person", f.org, { id: uid(), name, kind: "customer" }),
      ).rejects.toMatchObject({ hint: "invalid" });
    await expect(
      rpc(f.db, "save_person", f.org, { id: uid(), name: "CUSTOMER", kind: "customer" }),
    ).rejects.toMatchObject({ hint: "name_taken", message: "A customer called CUSTOMER already exists" });
    const p = await rpc(f.db, "save_person", f.org, { id: uid(), name: "customer", kind: "lender" });
    const changed = await rpc(f.db, "save_person", f.org, { id: p.id, phone: "123", note: "note" });
    expect(changed.version).toBe(p.version + 1);
    expect(changed.name).toBe(p.name);
    expect(await rpc(f.db, "save_person", f.org, { id: p.id, phone: "123", note: "note" })).toEqual(changed);
    const op = uid();
    const payload = { id: p.id, op_id: op, name: "Renamed" };
    const saved = await rpc(f.db, "save_person", f.org, payload);
    await rpc(f.db, "save_person", f.org, { id: p.id, name: "Renamed again" });
    expect(await rpc(f.db, "save_person", f.org, payload)).toEqual(saved);
    await expect(rpc(f.db, "save_person", f.org, { ...payload, name: "Conflict" })).rejects.toMatchObject({
      hint: "idempotency",
    });
    await expect(
      rpc(f.db, "save_person", f.org, { id: uid(), name: "Bad", kind: "other" }),
    ).rejects.toMatchObject({ hint: "person" });
  });
  it("control history prevents kind changes; person archive requires every control balance to be zero", async () => {
    const c = f.people.customer;
    const e = await f.post("sale", { amount: 100, income_account_id: f.byCode[4010], person_id: c });
    await expect(rpc(f.db, "save_person", f.org, { id: c, kind: "supplier" })).rejects.toMatchObject({
      hint: "person",
    });
    await expect(rpc(f.db, "save_person", f.org, { id: c, archived: true })).rejects.toMatchObject({
      hint: "has_balance",
    });
    await f.post("receive", { amount: 101, person_id: c, money_account_id: f.byRole.cash });
    await expect(rpc(f.db, "save_person", f.org, { id: c, archived: true })).rejects.toMatchObject({
      hint: "has_balance",
    });
    await f.post("sale", { amount: 1, income_account_id: f.byCode[4010], person_id: c });
    const archived = await rpc(f.db, "save_person", f.org, { id: c, archived: true });
    expect(archived.archived_at).toBeTruthy();
    await expect(
      f.post("sale", { amount: 1, income_account_id: f.byCode[4010], person_id: c }),
    ).rejects.toMatchObject({ hint: "archived", message: "customer is archived" });
    // Existing archived references remain editable; a new archived reference is refused.
    const edited = await f.edit(e, { memo: "Allowed existing reference" });
    expect(edited.memo).toBe("Allowed existing reference");
    const other = await f.post("sale", {
      amount: 1,
      income_account_id: f.byCode[4010],
      money_account_id: f.byRole.cash,
    });
    await expect(
      f.edit(other, { input: { amount: 1, income_account_id: f.byCode[4010], person_id: c } }),
    ).rejects.toMatchObject({ hint: "archived" });
    await rpc(f.db, "save_person", f.org, { id: c, archived: false });
  });
  it("allocates the next free code in every range and preserves account identity on edits", async () => {
    for (const [type, code, normal] of [
      ["asset", 1201, "dr"],
      ["liability", 2000, "cr"],
      ["equity", 3001, "cr"],
      ["income", 4000, "cr"],
      ["expense", 5001, "dr"],
    ] as const) {
      const a = await rpc(f.db, "save_account", f.org, { id: uid(), name: `New ${type}`, type });
      expect([a.code, a.normal, a.role, a.is_system]).toEqual([code, normal, null, false]);
      const renamed = await rpc(f.db, "save_account", f.org, {
        id: a.id,
        name: `Renamed ${type}`,
        code: 5999,
        role: "cash",
        normal: "cr",
        is_system: true,
      });
      expect([renamed.code, renamed.role, renamed.is_system, renamed.normal]).toEqual([
        code,
        null,
        false,
        normal,
      ]);
      await expect(
        rpc(f.db, "save_account", f.org, { id: a.id, type: type === "asset" ? "income" : "asset" }),
      ).rejects.toMatchObject({ hint: "account" });
    }
    const bank = await rpc(f.db, "save_account", f.org, { id: uid(), name: "Second bank", bank: true });
    expect([bank.code, bank.type, bank.role]).toEqual([1001, "asset", "bank"]);
    await expect(rpc(f.db, "save_account", f.org, { id: uid(), name: "No type" })).rejects.toMatchObject({
      hint: "account",
    });
    await expect(
      rpc(f.db, "save_account", f.org, { id: uid(), name: "sales", type: "income" }),
    ).rejects.toMatchObject({ hint: "name_taken" });
    await expect(
      rpc(f.db, "save_account", f.org, { id: uid(), name: "", type: "asset" }),
    ).rejects.toMatchObject({ hint: "invalid" });
  });
  it("system accounts cannot archive; financial accounts require zero; one active category remains", async () => {
    await expect(
      rpc(f.db, "save_account", f.org, { id: f.byRole.cash, archived: true }),
    ).rejects.toMatchObject({ hint: "account" });
    await f.post("owner_in", { amount: 10, money_account_id: f.byCode[1010] });
    await expect(
      rpc(f.db, "save_account", f.org, { id: f.byCode[1010], archived: true }),
    ).rejects.toMatchObject({ hint: "has_balance" });
    await f.post("owner_out", { amount: 10, money_account_id: f.byCode[1010] });
    expect(
      (await rpc(f.db, "save_account", f.org, { id: f.byCode[1010], archived: true })).archived_at,
    ).toBeTruthy();
    await expect(f.post("owner_in", { amount: 1, money_account_id: f.byCode[1010] })).rejects.toMatchObject({
      hint: "archived",
    });
    const incomes = (await report(f.db, "account_balances", f.org, DAY)).filter(a => a.type === "income");
    for (const a of incomes.slice(1))
      await rpc(f.db, "save_account", f.org, { id: a.account_id, archived: true });
    await expect(
      rpc(f.db, "save_account", f.org, { id: incomes[0]!.account_id, archived: true }),
    ).rejects.toMatchObject({ hint: "account" });
    for (const a of incomes.slice(1))
      await rpc(f.db, "save_account", f.org, { id: a.account_id, archived: false });
  });
  it("account ranges return codes_full when exhausted", async () => {
    // Exhaust via RPCs, preserving all authorization and code allocation rules.
    for (let i = 0; i < 97; i++)
      await rpc(f.db, "save_account", f.org, { id: uid(), name: `Extra bank ${i}`, bank: true });
    await expect(
      rpc(f.db, "save_account", f.org, { id: uid(), name: "Full bank", bank: true }),
    ).rejects.toMatchObject({ hint: "codes_full" });
  });
  it("existing archived account references can be edited but cannot be introduced", async () => {
    const sale = await f.post("sale", {
      amount: 10,
      income_account_id: f.byCode[4020],
      money_account_id: f.byRole.cash,
    });
    await rpc(f.db, "save_account", f.org, { id: f.byCode[4020], archived: true });
    await expect(
      f.post("sale", { amount: 1, income_account_id: f.byCode[4020], money_account_id: f.byRole.cash }),
    ).rejects.toMatchObject({ hint: "archived", message: "Service income is archived" });
    expect((await f.edit(sale, { memo: "Existing account" })).memo).toBe("Existing account");
    const other = await f.post("sale", {
      amount: 1,
      income_account_id: f.byCode[4010],
      money_account_id: f.byRole.cash,
    });
    await expect(
      f.edit(other, {
        input: { amount: 1, income_account_id: f.byCode[4020], money_account_id: f.byRole.cash },
      }),
    ).rejects.toMatchObject({ hint: "archived" });
    await rpc(f.db, "save_account", f.org, { id: f.byCode[4020], archived: false });
  });
  it.each(["liability", "equity"] as const)(
    "%s accounts require zero balances before archiving",
    async type => {
      const a = await rpc(f.db, "save_account", f.org, { id: uid(), name: `Archive ${type}`, type });
      const opening = await f.post("opening", { account_id: a.id, amount: 100 });
      await expect(rpc(f.db, "save_account", f.org, { id: a.id, archived: true })).rejects.toMatchObject({
        hint: "has_balance",
      });
      await rpc(f.db, "delete_entry", f.org, opening.id, opening.edit_version, uid());
      expect((await rpc(f.db, "save_account", f.org, { id: a.id, archived: true })).archived_at).toBeTruthy();
    },
  );
  it("items validate name/SKU uniqueness, income account, prices, units, quantity before archive", async () => {
    const item = await rpc(f.db, "save_item", f.org, {
      id: uid(),
      name: "SKU item",
      sku: "ABC",
      income_account_id: f.byCode[4010],
      sale_price: 101,
    });
    expect([item.unit, item.sale_price]).toEqual(["pcs", 101]);
    await expect(
      rpc(f.db, "save_item", f.org, { id: uid(), name: "sku ITEM", income_account_id: f.byCode[4010] }),
    ).rejects.toMatchObject({ hint: "name_taken" });
    await expect(
      rpc(f.db, "save_item", f.org, {
        id: uid(),
        name: "Other",
        sku: "abc",
        income_account_id: f.byCode[4010],
      }),
    ).rejects.toMatchObject({ hint: "sku_taken" });
    await expect(
      rpc(f.db, "save_item", f.org, { id: item.id, income_account_id: f.byRole.cash }),
    ).rejects.toMatchObject({ hint: "account" });
    for (const change of [{ name: "" }, { unit: "" }, { sku: "x".repeat(31) }])
      await expect(rpc(f.db, "save_item", f.org, { id: item.id, ...change })).rejects.toMatchObject({
        hint: "invalid",
      });
    await expect(rpc(f.db, "save_item", f.org, { id: item.id, sale_price: 1.1 })).rejects.toMatchObject({
      hint: "amount",
    });
    const purchase = await f.post("purchase", {
      items: [{ item_id: item.id, qty: 1, unit_cost: 101 }],
      money_account_id: f.byRole.cash,
    });
    await expect(rpc(f.db, "save_item", f.org, { id: item.id, archived: true })).rejects.toMatchObject({
      hint: "has_stock",
    });
    await f.post("sale", {
      items: [{ item_id: item.id, qty: 1, unit_price: 200 }],
      money_account_id: f.byRole.cash,
    });
    expect((await rpc(f.db, "save_item", f.org, { id: item.id, archived: true })).archived_at).toBeTruthy();
    await expect(
      f.post("sale", {
        items: [{ item_id: item.id, qty: 1, unit_price: 200 }],
        money_account_id: f.byRole.cash,
      }),
    ).rejects.toMatchObject({ hint: "archived" });
    await f.edit(purchase, { memo: "Archived item already present" });
    const fresh = await f.post("sale", {
      amount: 1,
      income_account_id: f.byCode[4010],
      money_account_id: f.byRole.cash,
    });
    await expect(
      f.edit(fresh, {
        input: { items: [{ item_id: item.id, qty: 1, unit_price: 1 }], money_account_id: f.byRole.cash },
      }),
    ).rejects.toMatchObject({ hint: "archived" });
  });
  it("organization/profile saves validate lengths, preserve protected fields and no-op retries", async () => {
    const p = {
      name: "Updated business",
      phone: "123",
      address: "Address",
      fy_start_month: 1,
      currency: "USD",
      timezone: "UTC",
      lock_date: "2099-01-01",
    };
    const saved = await rpc(f.db, "save_organization", f.org, p);
    expect([saved.name, saved.fy_start_month, saved.currency, saved.timezone, saved.lock_date]).toEqual([
      "Updated business",
      1,
      "PKR",
      "Asia/Karachi",
      null,
    ]);
    expect(await rpc(f.db, "save_organization", f.org, p)).toEqual(saved);
    for (const changes of [{ name: "" }, { phone: "x".repeat(31) }, { address: "x".repeat(201) }])
      await expect(rpc(f.db, "save_organization", f.org, changes)).rejects.toMatchObject({ hint: "invalid" });
    for (const fy_start_month of [0, 13, 1.5, "1"])
      await expect(rpc(f.db, "save_organization", f.org, { fy_start_month })).rejects.toMatchObject({
        hint: "amount",
      });
    const profile = await rpc(f.db, "save_profile", { name: "New name", photo_path: "avatars/me.png" });
    expect(await rpc(f.db, "save_profile", { name: "New name", photo_path: "avatars/me.png" })).toEqual(
      profile,
    );
    await expect(rpc(f.db, "save_profile", { photo_path: "x".repeat(301) })).rejects.toMatchObject({
      hint: "invalid",
    });
    expect((await rpc(f.db, "save_profile", { name: "Restored" })).user_id).toBe(f.userA);
  });
});

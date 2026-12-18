import { beforeEach, describe, expect, it, vi } from "vitest";
import { setSecurityPrincipal } from "../src/lib/security";
import { createSupplier, manageSupplier, readCurrentPartyObligations, readSupplierStatement, readSuppliers } from "../src/services/partyBalanceService";

const mocks = vi.hoisted(() => ({ authorize: vi.fn(), rpc: vi.fn(), result: vi.fn() }));
vi.mock("../src/services/ledgerReadPolicy", () => ({ requireAuthoritativeCloudRead: mocks.authorize }));
vi.mock("../src/lib/supabase", () => ({ getSupabaseClient: () => ({ rpc: mocks.rpc }) }));
const owner = { id: "owner", organizationId: "shop", role: "OWNER" as const, fullName: "Owner" };
const obligations = { receivables: { amount: "500000", count: 1 }, payables: { amount: "300000", count: 2 } };
beforeEach(() => {
  vi.resetAllMocks();
  setSecurityPrincipal(null);
  setSecurityPrincipal(owner);
  mocks.authorize.mockResolvedValue(undefined);
  mocks.rpc.mockReturnValue({ abortSignal: mocks.result });
  mocks.result.mockResolvedValue({ data: obligations, error: null });
});
describe("verified current party balances", () => {
  it("reads both obligations in one scoped read", async () => {
    await expect(readCurrentPartyObligations()).resolves.toEqual(obligations);
    expect(mocks.rpc).toHaveBeenCalledWith("party_read", { p_org: "shop", p_query: { obligations: true } });
  });
  it("blocks cashiers before dispatch", async () => {
    setSecurityPrincipal({ ...owner, role: "CASHIER" });
    await expect(readCurrentPartyObligations()).rejects.toThrow(/owner or manager/i);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("discards the result after a workspace change", async () => {
    mocks.result.mockImplementation(async () => { setSecurityPrincipal(null); return { data: obligations, error: null }; });
    await expect(readCurrentPartyObligations()).rejects.toThrow(/workspace changed/i);
  });
  it("rejects unsafe or negative amounts instead of displaying zero", async () => {
    mocks.result.mockResolvedValue({ data: { ...obligations, payables: { amount: "-1", count: 1 } }, error: null });
    await expect(readCurrentPartyObligations()).rejects.toThrow(/verified/i);
  });
  it("rejects a customer in the supplier list", async () => {
    mocks.result.mockResolvedValue({ data: { rows: [{ id: "x", kind: "CUSTOMER", name: "X" }], hasMore: false,
      cursor: null, asOf: "2026-12-17", summary: { dueMinor: "0", advanceMinor: "0", overdueMinor: "0" } }, error: null });
    await expect(readSuppliers()).rejects.toThrow(/supplier account/i);
  });
});

describe("supplier accounts", () => {
  const supplier = { id: "supplier", kind: "SUPPLIER", name: "Supplier", phone: "", notes: "",
    active: true, version: 1, accountNumber: "2100-1", dueMinor: "500000", advanceMinor: "0", overdueMinor: "0" };
  const opening = { name: "Supplier", phone: "", notes: "", openingMinor: "500000", openingDirection: "DUE" as const, date: "2026-12-17" };
  it("creates an opening balance with a stable scoped operation", async () => {
    mocks.rpc.mockResolvedValue({ data: supplier, error: null });
    await expect(createSupplier("same-operation", opening)).resolves.toEqual(supplier);
    expect(mocks.rpc).toHaveBeenCalledWith("party_write", { p_org: "shop", p_operation: "same-operation", p_action: "CREATE",
      p_data: { ...opening, kind: "SUPPLIER" } });
  });
  it("rejects supplier creation for a cashier before dispatch", async () => {
    setSecurityPrincipal({ ...owner, role: "CASHIER" });
    await expect(createSupplier("operation", opening)).rejects.toMatchObject({ uncertain: false });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("edits and removes a payable account using its verified version", async () => {
    mocks.rpc.mockResolvedValue({ data: supplier, error: null });
    await expect(manageSupplier("edit-id", "EDIT", { partyId: supplier.id, version: 1, name: "Renamed" })).resolves.toEqual(supplier);
    expect(mocks.rpc).toHaveBeenCalledWith("party_write", { p_org: "shop", p_operation: "edit-id", p_action: "EDIT", p_data: { partyId: supplier.id, version: 1, name: "Renamed", kind: "SUPPLIER" } });
    mocks.rpc.mockResolvedValue({ data: { ...supplier, active: false, dueMinor: "0" }, error: null });
    await expect(manageSupplier("remove-id", "ARCHIVE", { partyId: supplier.id, version: 1 })).resolves.toMatchObject({ active: false });
  });
  it("rejects a statement for the wrong account", async () => {
    mocks.result.mockResolvedValue({ data: { contact: supplier, documents: [], payments: [] }, error: null });
    await expect(readSupplierStatement("other")).rejects.toThrow(/verified/i);
  });
});

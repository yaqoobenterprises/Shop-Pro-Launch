import { describe, expect, it, vi } from "vitest";
import { readCashbookReport } from "../src/services/cashbookReadService";
import { cashbookRpc } from "../src/services/cashbookRpc";
import { setSecurityPrincipal } from "../src/lib/security";
vi.mock("../src/services/ledgerReadPolicy", () => ({ requireAuthoritativeCloudRead: vi.fn().mockResolvedValue(undefined) }));
vi.mock("../src/services/cashbookRpc", () => ({ cashbookRpc: vi.fn() }));
const owner = { id: "a", organizationId: "shop-a", role: "OWNER" as const, fullName: "Owner" };
describe("report/session race", () => {
  it.each(["renew", "logout", "role", "shop", "reentry"])("accepts only the same uninterrupted authorization: %s", async change => {
    setSecurityPrincipal(owner);
    let resolve!: (result: unknown) => void;
    vi.mocked(cashbookRpc).mockImplementationOnce(() => new Promise(done => { resolve = done; }) as never);
    const request = readCashbookReport({}, "day", null);
    await Promise.resolve();
    if (change === "logout" || change === "reentry") setSecurityPrincipal(null);
    if (change === "renew" || change === "reentry") setSecurityPrincipal({ ...owner });
    if (change === "role") setSecurityPrincipal({ ...owner, role: "CASHIER" });
    if (change === "shop") setSecurityPrincipal({ ...owner, organizationId: "shop-b" });
    const data = { organizationId: "shop-a", revision: "r1", asOf: "2026-12-15T00:00:00Z", comparison: null };
    resolve({ data, error: null });
    if (change === "renew") await expect(request).resolves.toEqual(data);
    else await expect(request).rejects.toThrow("could not verify");
  });
});

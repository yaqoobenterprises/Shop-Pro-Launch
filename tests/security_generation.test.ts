import { describe, expect, it } from "vitest";
import { getSecurityPrincipal, isCurrentSecurityPrincipal, setSecurityPrincipal } from "../src/lib/security";
const owner = { id: "a", organizationId: "shop-a", role: "OWNER" as const, fullName: "Owner" };
describe("workspace authorization generation", () => {
  it("keeps an in-flight read valid through same-account token and profile renewal", () => {
    setSecurityPrincipal(owner); const principal = getSecurityPrincipal();
    setSecurityPrincipal({ ...owner, fullName: "Updated name" });
    expect(isCurrentSecurityPrincipal(principal)).toBe(true);
  });
  it.each([null, { ...owner, organizationId: "shop-b" }, { ...owner, role: "CASHIER" as const }, { ...owner, id: "b" }])("invalidates old reads across revocation, shop, role or account changes: %j", next => {
    setSecurityPrincipal(owner); const principal = getSecurityPrincipal();
    setSecurityPrincipal(next);
    expect(isCurrentSecurityPrincipal(principal)).toBe(false);
    setSecurityPrincipal(owner);
    expect(isCurrentSecurityPrincipal(principal)).toBe(false);
  });
});

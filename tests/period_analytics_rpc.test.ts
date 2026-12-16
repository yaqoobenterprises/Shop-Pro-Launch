import { beforeEach, describe, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({
  rpc: vi.fn(), rows: vi.fn(), requireCloud: vi.fn(), demo: vi.fn(),
  principal: { id: "user-a", organizationId: "shop-a", role: "OWNER" },
}));
vi.mock("../src/lib/security", () => ({ getSecurityPrincipal: () => mock.principal, isCurrentSecurityPrincipal: (principal: unknown) => principal === mock.principal }));
vi.mock("../src/lib/supabase", () => ({ getSupabaseClient: () => ({ rpc: mock.rpc }) }));
vi.mock("../src/services/ledgerService", () => ({ ledgerService: { getAllFilteredTransactions: mock.rows } }));
vi.mock("../src/services/ledgerReadPolicy", () => ({ isDemoOrganization: mock.demo, requireAuthoritativeCloudRead: mock.requireCloud }));

import { loadPeriodAnalytics } from "../src/services/periodAnalyticsService";
const range = { startDate: "2026-11-01", endDate: "2026-11-03" };
const response = () => ({
  organizationId: "shop-a", revision: "22", asOf: "2026-11-03T10:00:00Z", comparison: null,
  report: {
    range: { fromDate: range.startDate, toDate: range.endDate }, grouping: "day",
    totals: { income_paisa: 30001, expense_paisa: 10000, net_profit_paisa: 20001, transaction_count: 2,
      capital_in_paisa: 0, withdrawal_paisa: 0, adjustment_in_paisa: 0, adjustment_out_paisa: 0 },
    trend: [{ key: "2026-11-02", income_paisa: 30001, expense_paisa: 10000, net_profit_paisa: 20001, transaction_count: 2 }],
    categories: [
      { key:'income:income',category_id:'income',category_name:'Income',type:'income',total_paisa:30001,entry_count:1 },
      { key:'category-a:expense',category_id:'category-a',category_name:'Paper',type:'expense',total_paisa:10000,entry_count:1 },
    ],
  },
});
beforeEach(() => { vi.resetAllMocks(); mock.demo.mockReturnValue(false); mock.requireCloud.mockResolvedValue(undefined); });

describe("revision-aware period analytics", () => {
  it("uses server totals and fills empty days without downloading the register", async () => {
    mock.rpc.mockResolvedValue({ data: response(), error: null });
    const result = await loadPeriodAnalytics(range);
    expect(result.totals.income_paisa).toBe(30001);
    expect(result.records).toBeUndefined();
    expect(result.trend.map(day => day.income_paisa)).toEqual([0, 30001, 0]);
    expect(mock.requireCloud).toHaveBeenCalledOnce();
    expect(mock.rows).not.toHaveBeenCalled();
  });
  it("passes the selected type and category", async () => {
    const data = response();
    data.report.totals = { ...data.report.totals,income_paisa:0,net_profit_paisa:-10000,transaction_count:1 };
    data.report.trend = [{ ...data.report.trend[0],income_paisa:0,net_profit_paisa:-10000,transaction_count:1 }];
    data.report.categories = [data.report.categories[1]];
    mock.rpc.mockResolvedValue({ data, error: null });
    await loadPeriodAnalytics({ ...range, type: "expense", categoryId: "category-a" });
    expect(mock.rpc).toHaveBeenCalledWith("cashbook_read_report", {
      p_filters: { ...range, type: "expense", categoryId: "category-a", accountId: "all", status: "active" },
      p_group: "auto", p_previous: null,
    });
  });
  it("rejects unauthorized, cross-workspace and imprecise results", async () => {
    mock.rpc.mockResolvedValueOnce({ data: null, error: new Error("denied") });
    await expect(loadPeriodAnalytics(range)).rejects.toThrow("could not verify");
    mock.rpc.mockResolvedValueOnce({ data: { ...response(), organizationId: "other-shop" }, error: null });
    await expect(loadPeriodAnalytics(range)).rejects.toThrow("could not verify");
    const data = response(); data.report.totals.income_paisa = Number.MAX_SAFE_INTEGER + 1;
    mock.rpc.mockResolvedValueOnce({ data, error: null });
    await expect(loadPeriodAnalytics(range)).rejects.toThrow("precision");
  });
  it("keeps demo reads local", async () => {
    mock.demo.mockReturnValue(true); mock.rows.mockResolvedValue([]);
    expect(await loadPeriodAnalytics(range)).toMatchObject({ records: [], totals: { transaction_count: 0 } });
    expect(mock.rpc).not.toHaveBeenCalled();
  });
});

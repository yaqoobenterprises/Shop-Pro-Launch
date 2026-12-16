import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  setupDemoWorkspace,
  resumeDemoWorkspace,
  cleanupDemoWorkspace,
  isDemoSessionActive,
  DEMO_ORG,
  DEMO_USER,
} from "../src/services/demoModeService";
import { readDemoInsight } from "../src/components/chat/DemoLedgerMate";
import { setSecurityPrincipal } from "../src/lib/security";
import { formatPaisa } from "../src/lib/money";
import { getKarachiBusinessDate } from "../src/lib/dates";
import { enqueueOfflineTransaction, dequeueOfflineTransaction, getOfflineQueue } from "../src/services/offlineQueue";

describe("Guest Demo Sandbox Isolation & Workspace Lifecycle", () => {
  beforeEach(async () => {
    await cleanupDemoWorkspace();
    localStorage.clear();
  });

  afterEach(async () => {
    await cleanupDemoWorkspace();
    localStorage.clear();
    vi.useRealTimers();
  });

  it("isDemoSessionActive returns false when demo is not initiated", () => {
    expect(isDemoSessionActive()).toBe(false);
  });

  it("setupDemoWorkspace seeds isolated demo data correctly", async () => {
    const demoData = await setupDemoWorkspace();

    expect(isDemoSessionActive()).toBe(true);
    expect(demoData.organization.id).toBe(DEMO_ORG.id);
    expect(demoData.organization.name).toBe("Maple Print & Stationery");
    expect(demoData.user.avatar_url).toMatch(/^\/avatars\/avatar-\d{2}\.svg$/);
    expect(demoData.user.id).toBe(DEMO_USER.id);
    expect(demoData.user.role).toBe("OWNER");

    // Accounts seeded
    expect(demoData.accounts.length).toBe(3);
    const accountNames = demoData.accounts.map((a) => a.name);
    expect(accountNames).toContain("Cash Drawer");
    expect(accountNames).toContain("Meezan Bank (Shop Acct)");
    expect(accountNames).toContain("JazzCash Merchant");

    // Transactions seeded
    expect(new Set(demoData.transactions.map(t => t.businessDate)).size).toBe(62);
    expect(demoData.transactions).toHaveLength(496);
    expect(new Set(demoData.transactions.map(t => t.categoryId)).size).toBe(6);
    const today = demoData.transactions.filter(t => t.businessDate === getKarachiBusinessDate());
    expect(today).toHaveLength(8);
    expect(today.every(t => Date.parse(t.deviceEntryTime) <= Date.now())).toBe(true);
    expect(demoData.transactions.every(t => t.organizationId === DEMO_ORG.id)).toBe(true);
    for (const account of demoData.accounts) {
      const movement = demoData.transactions.filter(t => t.accountId === account.id)
        .reduce((sum, t) => sum + (t.type === "expense" ? -t.amountPaisa : t.amountPaisa), 0);
      expect(account.opening_balance * 100 + movement).toBe(account.balance_paisa);
    }
    const totalIncome = demoData.transactions
      .filter((t) => t.type === "income")
      .reduce((sum, t) => sum + t.amountPaisa, 0);
    expect(totalIncome).toBeGreaterThan(0);

    // Verify localStorage has demo items
    expect(localStorage.getItem("yaqoob_demo_mode")).toBe("true");
    expect(localStorage.getItem("yaqoob_demo_accounts")).toBeTruthy();
    expect(localStorage.getItem("yaqoob_demo_transactions")).toBeTruthy();
  });

  it("serializes overlapping workspace setup without duplicating sample entries", async () => {
    const [demo] = await Promise.all([setupDemoWorkspace(), setupDemoWorkspace()]);
    const queuedDemoTransactions = (await getOfflineQueue()).filter(
      (transaction) => transaction.organizationId === DEMO_ORG.id,
    );

    expect(queuedDemoTransactions).toHaveLength(demo.transactions.length);
    expect(new Set(queuedDemoTransactions.map((transaction) => transaction.id)).size).toBe(demo.transactions.length);
  });

  it("replaces a legacy cached demo while keeping another shop's pending records", async () => {
    const initial = await setupDemoWorkspace();
    const real = { ...initial.transactions[0], id:"real-test-entry", idempotencyKey:"real-test-entry", organizationId:"another-shop" };
    await enqueueOfflineTransaction(real);
    try {
      localStorage.removeItem("yaqoob_demo_seed_version");
      const resumed = await resumeDemoWorkspace();
      expect(resumed.transactions).toHaveLength(496);
      expect(localStorage.getItem("yaqoob_demo_seed_version")).toBe("3");
      expect((await getOfflineQueue()).find(row=>row.id===real.id)).toEqual(real);
    } finally { await dequeueOfflineTransaction(real.idempotencyKey); }
  });

  it("preserves same-day demo activity and populates the next business day", async () => {
    vi.useFakeTimers({toFake:["Date"]});
    vi.setSystemTime(new Date("2026-12-15T23:00:00+05:00"));
    const initial = await setupDemoWorkspace();
    const extra = {...initial.transactions[0], id:"extra-demo-entry", idempotencyKey:"extra-demo-entry"};
    await enqueueOfflineTransaction(extra);
    expect((await resumeDemoWorkspace()).transactions.some(row=>row.id===extra.id)).toBe(true);
    vi.setSystemTime(new Date("2026-12-16T06:00:00+05:00"));
    const next = await resumeDemoWorkspace();
    expect(next.transactions.filter(row=>row.businessDate==="2026-12-16")).toHaveLength(8);
    expect(next.transactions).toHaveLength(496);
    expect((await resumeDemoWorkspace()).transactions).toHaveLength(496);
  });

  it("derives read-only insights from the isolated demo records and rejects non-demo principals", async () => {
    const demo = await setupDemoWorkspace();
    setSecurityPrincipal(DEMO_USER);
    try {
      const rows = demo.transactions.filter(row=>row.businessDate===getKarachiBusinessDate());
      const income = rows.filter(row=>row.type==="income").reduce((sum,row)=>sum+row.amountPaisa,0);
      expect(await readDemoInsight("today")).toContain("Income: "+formatPaisa(income));
      expect(await readDemoInsight("today")).toContain("Transactions: 8");
      expect(await readDemoInsight("balances")).toEqual(demo.accounts.map(account=>account.name+": "+formatPaisa(account.balance_paisa)));
      setSecurityPrincipal({...DEMO_USER,organization_id:"another-shop"});
      await expect(readDemoInsight("today")).rejects.toThrow("only available");
    } finally { setSecurityPrincipal(null); }
  });

  it("cleanupDemoWorkspace thoroughly purges demo state without residual keys", async () => {
    await setupDemoWorkspace();
    expect(isDemoSessionActive()).toBe(true);

    await cleanupDemoWorkspace();

    expect(isDemoSessionActive()).toBe(false);
    expect(localStorage.getItem("yaqoob_demo_mode")).toBeNull();
    expect(localStorage.getItem("yaqoob_demo_accounts")).toBeNull();
    expect(localStorage.getItem("yaqoob_demo_transactions")).toBeNull();
  });
});

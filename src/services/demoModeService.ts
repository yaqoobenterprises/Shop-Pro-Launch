import { Organization, UserProfile } from "../types";
import { LedgerAccount } from "../types/ledger";
import { getKarachiBusinessDate } from "../lib/dates";
import { getCachedAccounts, replaceCachedAccounts } from "./offlineAccountStore";
import { enqueueOfflineTransaction, getOfflineQueue, dequeueOfflineTransaction, type QueuedTransaction } from "./offlineQueue";
import { SEED_CATEGORIES } from "../parser/matcher";
import { sqliteRepository } from "./sqliteRepository";

export const DEMO_ORGANIZATION_ID = "demo-shop-org-0001";
export const DEMO_USER_ID = "demo-user-0001";

export const DEMO_ORGANIZATION: Organization = {
  id: DEMO_ORGANIZATION_ID,
  name: "Maple Print & Stationery",
  owner_name: "Ali Ahmed",
  phone: "",
  address: "Karachi, Pakistan",
  currency: "PKR",
  currency_symbol: "Rs.",
  country: "Pakistan",
  timezone: "Asia/Karachi",
  business_category: "Printing & Stationery",
  tax_rate: 0,
  tax_enabled: false,
  invoice_prefix: "DEMO-",
  next_invoice_number: 1042,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

export const DEMO_PROFILE: UserProfile = {
  id: DEMO_USER_ID,
  email: "",
  full_name: "Ali Ahmed",
  role: "OWNER",
  organization_id: DEMO_ORGANIZATION_ID,
  is_active: true,
  avatar_url: "/avatars/avatar-08.svg",
  created_at: new Date().toISOString(),
};

export const DEMO_ORG = DEMO_ORGANIZATION;
export const DEMO_USER = DEMO_PROFILE;

export function isDemoSessionActive(): boolean {
  try {
    return localStorage.getItem("yaqoob_demo_mode") === "true";
  } catch {
    return false;
  }
}

export const DEMO_ACCOUNTS: LedgerAccount[] = [
  {
    id: "demo-acc-cash-1",
    organization_id: DEMO_ORGANIZATION_ID,
    name: "Cash Drawer",
    type: "CASH",
    balance_paisa: 4500000, // Rs 45,000
    current_balance: 45000,
    opening_balance: 30000,
    is_active: true,
    is_default: true,
    created_at: new Date().toISOString(),
  },
  {
    id: "demo-acc-bank-1",
    organization_id: DEMO_ORGANIZATION_ID,
    name: "Meezan Bank (Shop Acct)",
    type: "BANK",
    balance_paisa: 12500000, // Rs 125,000
    current_balance: 125000,
    opening_balance: 100000,
    is_active: true,
    is_default: false,
    created_at: new Date().toISOString(),
  },
  {
    id: "demo-acc-wallet-1",
    organization_id: DEMO_ORGANIZATION_ID,
    name: "JazzCash Merchant",
    type: "DIGITAL_WALLET",
    balance_paisa: 1850000, // Rs 18,500
    current_balance: 18500,
    opening_balance: 10000,
    is_active: true,
    is_default: false,
    created_at: new Date().toISOString(),
  },
];

export interface DemoWorkspaceSetupResult {
  organization: Organization;
  profile: UserProfile;
  user: UserProfile;
  accounts: LedgerAccount[];
  transactions: any[];
}

// Version the disposable local workspace, not any real-shop records.
const DEMO_SEED_VERSION = "3";
const DEMO_SEED_VERSION_KEY = "yaqoob_demo_seed_version";
const DEMO_SEED_DATE_KEY = "yaqoob_demo_seed_date";
let demoWorkspaceSetup: Promise<DemoWorkspaceSetupResult> | null = null;

export function setupDemoWorkspace(): Promise<DemoWorkspaceSetupResult> {
  if (!demoWorkspaceSetup) {
    demoWorkspaceSetup = seedDemoWorkspace().finally(() => {
      demoWorkspaceSetup = null;
    });
  }
  return demoWorkspaceSetup;
}

export async function resumeDemoWorkspace(): Promise<DemoWorkspaceSetupResult> {
  const [accounts, queue] = await Promise.all([getCachedAccounts(DEMO_ORGANIZATION_ID), getOfflineQueue()]);
  const transactions = queue.filter(row => row.organizationId === DEMO_ORGANIZATION_ID);
  const today = getKarachiBusinessDate();
  let currentSeed = false;
  try {
    currentSeed = localStorage.getItem(DEMO_SEED_VERSION_KEY) === DEMO_SEED_VERSION &&
      localStorage.getItem(DEMO_SEED_DATE_KEY) === today;
  } catch {
    currentSeed = transactions.some(row => row.id === "demo-history-v3-" + today + "-7");
  }
  // Older demo caches and a new business day get a fresh, complete sandbox.
  // Same-day visits preserve entries and changes made while exploring.
  if (!accounts.length || !currentSeed || !transactions.some(row => row.businessDate === today)) return setupDemoWorkspace();
  return { organization: DEMO_ORGANIZATION, profile: DEMO_PROFILE, user: DEMO_PROFILE,
    accounts, transactions };
}

async function seedDemoWorkspace(): Promise<DemoWorkspaceSetupResult> {
  const todayStr = getKarachiBusinessDate();

  // Populate the isolated demo using the same category IDs and transaction
  // records consumed by the real Cash Book, Accounts and Reports read paths.
  const demoTransactions: QueuedTransaction[] = [];
  const now = Date.now();
  const descriptions = [
    ["Photocopy order", "University notes printing", "Colour document printing", "Office bulk print", "Passport form print"],
    ["Legal stamp paper sale", "Rent agreement stamp paper", "Affidavit stamp paper", "Agreement paper sale"],
    ["Document lamination", "ID card lamination", "Certificate lamination", "A4 lamination"],
  ];
  const costs = [
    ["A4 paper restock", "Legal paper purchase", "Photocopy paper cartons"],
    ["Electricity bill", "Shop refreshments", "Printer maintenance", "Internet bill", "Toner supplies"],
    ["Stamp paper stock", "Stamp paper supplier payment", "Legal stationery restock"],
  ];
  const incomeCategories = SEED_CATEGORIES.filter(category => category.kind === "income");
  const expenseCategories = SEED_CATEGORIES.filter(category => category.kind === "expense");
  for (let offset = 61; offset >= 0; offset--) {
    const date = new Date(todayStr + "T00:00:00+05:00");
    date.setUTCDate(date.getUTCDate() - offset);
    const day = new Date(date.getTime() + 5 * 3600000).toISOString().slice(0, 10);
    const index = 61 - offset;
    for (let slot = 0; slot < 8; slot++) {
      const income = slot < 5;
      const categoryIndex = (index + slot) % 3;
      const category = (income ? incomeCategories : expenseCategories)[categoryIndex];
      const account = DEMO_ACCOUNTS[(index + slot) % DEMO_ACCOUNTS.length];
      const amount = income
        ? 50 + ((index * 317 + slot * 593 + categoryIndex * 113) % 160) * 10
        : 80 + ((index * 197 + slot * 127) % 125) * 10;
      const labels = (income ? descriptions : costs)[categoryIndex];
      const note = labels[(index + slot) % labels.length];
      const nominalTime = date.getTime() + (8 + slot) * 3600000;
      // Keep today's activity populated even before shop opening, without future timestamps.
      const time = offset === 0 ? Math.min(nominalTime, now - (7 - slot) * 60000) < date.getTime()
        ? Math.max(date.getTime(), Math.min(nominalTime, now))
        : Math.min(nominalTime, now - (7 - slot) * 60000) : nominalTime;
      const id = "demo-history-v3-" + day + "-" + slot;
      demoTransactions.push({ id, idempotencyKey:id, organizationId: DEMO_ORGANIZATION_ID,
        createdBy: DEMO_USER_ID, createdByName: DEMO_PROFILE.full_name, accountId: account.id,
        type: income ? "income" : "expense", amountPaisa: amount * 100, categoryId:category.id,
        categoryName:category.name, businessDate:day, deviceEntryTime:new Date(time).toISOString(),
        note, rawText:note, status:"queued", attempts:0, createdAt:time });
    }
  }
  const accounts = DEMO_ACCOUNTS.map(account => {
    const movement = demoTransactions.filter(tx => tx.accountId === account.id)
      .reduce((sum,tx) => sum + (tx.type === "expense" ? -tx.amountPaisa : tx.amountPaisa), 0);
    const balance_paisa = account.opening_balance * 100 + movement;
    return { ...account, balance_paisa, current_balance: balance_paisa / 100 };
  });
  try {
    localStorage.setItem(`shop-pro:parser-categories:${DEMO_ORGANIZATION_ID}`, JSON.stringify(SEED_CATEGORIES));
  } catch { /* Built-in categories remain available. */ }

  // Never remove or overwrite another organization's locally stored records.
  const existingQueue = await getOfflineQueue();
  for (const item of existingQueue) {
    if (item.organizationId === DEMO_ORGANIZATION_ID) await dequeueOfflineTransaction(item.idempotencyKey);
  }
  // Bounded batches avoid hundreds of simultaneous IndexedDB connections.
  for (let index = 0; index < demoTransactions.length; index += 12) {
    await Promise.all(demoTransactions.slice(index,index+12).map(enqueueOfflineTransaction));
  }
  await replaceCachedAccounts(DEMO_ORGANIZATION_ID, accounts);

  // 5. Cache locally in SQLite if available
  try {
    await sqliteRepository.createLocalOwnerAccount(
      DEMO_ORGANIZATION,
      DEMO_PROFILE,
    );
  } catch {
    // The demo session remains usable without a native SQLite account.
  }

  try {
    localStorage.setItem("yaqoob_demo_mode", "true");
    localStorage.setItem("yaqoob_demo_accounts", JSON.stringify(accounts));
    localStorage.setItem("yaqoob_demo_transactions", JSON.stringify(demoTransactions));
    localStorage.setItem(DEMO_SEED_VERSION_KEY, DEMO_SEED_VERSION);
    localStorage.setItem(DEMO_SEED_DATE_KEY, todayStr);
  } catch {
    // IndexedDB-backed demo data remains available if localStorage is blocked.
  }

  return {
    organization: DEMO_ORGANIZATION,
    profile: DEMO_PROFILE,
    user: DEMO_PROFILE,
    accounts,
    transactions: demoTransactions,
  };
}

export async function cleanupDemoWorkspace(): Promise<void> {
  // 1. Remove demo queue transactions
  const queue = await getOfflineQueue();
  for (const item of queue) {
    if (item.organizationId === DEMO_ORGANIZATION_ID) {
      await dequeueOfflineTransaction(item.idempotencyKey);
    }
  }

  // 2. Remove demo accounts
  await replaceCachedAccounts(DEMO_ORGANIZATION_ID, []);

  // 3. Clear localStorage markers
  try {
    localStorage.removeItem(`shop-pro:parser-categories:${DEMO_ORGANIZATION_ID}`);
    localStorage.removeItem(`shop-pro:category-suggestions:${DEMO_ORGANIZATION_ID}:${DEMO_USER_ID}`);
    localStorage.removeItem("yaqoob_demo_mode");
    localStorage.removeItem("yaqoob_demo_accounts");
    localStorage.removeItem("yaqoob_demo_transactions");
    localStorage.removeItem(DEMO_SEED_VERSION_KEY);
    localStorage.removeItem(DEMO_SEED_DATE_KEY);
  } catch {
    // Cleanup continues in memory when localStorage is unavailable.
  }
}

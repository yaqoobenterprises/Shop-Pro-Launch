import { getSecurityPrincipal, isCurrentSecurityPrincipal } from "../lib/security";
import { getSupabaseClient } from "../lib/supabase";
import { creditAmount } from "./customerCreditService";
import { requireAuthoritativeCloudRead } from "./ledgerReadPolicy";

export interface SupplierBalance {
  id: string; kind: "SUPPLIER"; name: string; phone: string;
  dueMinor: string; advanceMinor: string; overdueMinor: string;
}
export interface SupplierList {
  rows: SupplierBalance[]; hasMore: boolean;
  cursor: { name: string; id: string } | null;
  summary: { dueMinor: string; advanceMinor: string; overdueMinor: string };
  asOf: string;
}
export interface CurrentPartyObligations {
  receivables: { amount: string; count: number };
  payables: { amount: string; count: number };
}

async function readParty(query: Record<string, unknown>): Promise<unknown> {
  const principal = getSecurityPrincipal();
  await requireAuthoritativeCloudRead(principal, "party balances");
  if (!principal || !isCurrentSecurityPrincipal(principal) || !["OWNER", "MANAGER"].includes(principal.role)) {
    throw new Error("Active owner or manager access required.");
  }
  const { data, error } = await getSupabaseClient().rpc("party_read", {
    p_org: principal.organizationId, p_query: query,
  }).abortSignal(AbortSignal.timeout(15_000));
  if (!isCurrentSecurityPrincipal(principal)) throw new Error("The active workspace changed. Reopen Accounts.");
  if (error) throw new Error(error.message || "Party balances could not be loaded.");
  return data;
}

function verifyAmount(value: string) {
  if (typeof value !== "string" || creditAmount(value) < 0) throw new Error("The party balance could not be verified.");
}

export async function readSuppliers(search = "", after?: SupplierList["cursor"]): Promise<SupplierList> {
  const result = await readParty({ kind: "SUPPLIER", state: "active", search, ...(after ? { after } : {}) }) as SupplierList | null;
  if (!result || !Array.isArray(result.rows) || typeof result.hasMore !== "boolean" || !result.summary || !result.asOf ||
      (result.hasMore && (!result.cursor?.id || typeof result.cursor.name !== "string"))) throw new Error("Supplier balances could not be verified.");
  const ids = new Set<string>();
  for (const row of result.rows) {
    if (!row.id || row.kind !== "SUPPLIER" || typeof row.name !== "string" || ids.has(row.id)) throw new Error("Supplier account could not be verified.");
    ids.add(row.id);
    verifyAmount(row.dueMinor); verifyAmount(row.advanceMinor); verifyAmount(row.overdueMinor);
  }
  verifyAmount(result.summary.dueMinor); verifyAmount(result.summary.advanceMinor); verifyAmount(result.summary.overdueMinor);
  return result;
}

export async function readCurrentPartyObligations(): Promise<CurrentPartyObligations> {
  const result = await readParty({ obligations: true }) as CurrentPartyObligations | null;
  if (!result?.receivables || !result.payables) throw new Error("Outstanding obligations could not be verified.");
  for (const value of [result.receivables, result.payables]) {
    verifyAmount(value.amount);
    if (!Number.isSafeInteger(value.count) || value.count < 0) throw new Error("Outstanding obligations could not be verified.");
  }
  return result;
}

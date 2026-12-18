import { getSecurityPrincipal, isCurrentSecurityPrincipal } from "../lib/security";
import { getSupabaseClient } from "../lib/supabase";
import { creditAmount, CustomerCreditError } from "./customerCreditService";
import { LOCAL_LEDGER_CHANGE_EVENT } from "../lib/ledgerRefresh";
import { requireAuthoritativeCloudRead } from "./ledgerReadPolicy";

export interface SupplierBalance {
  id: string; kind: "SUPPLIER"; name: string; phone: string;
  active: boolean; version: number; accountNumber: string; notes: string;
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

async function verifiedPrincipal() {
  const principal = getSecurityPrincipal();
  await requireAuthoritativeCloudRead(principal, "party balances");
  if (!principal || !isCurrentSecurityPrincipal(principal) || !["OWNER", "MANAGER"].includes(principal.role)) {
    throw new Error("Active owner or manager access required.");
  }
  return principal;
}

async function readParty(query: Record<string, unknown>): Promise<unknown> {
  const principal = await verifiedPrincipal();
  if (!isCurrentSecurityPrincipal(principal)) throw new Error("The active workspace changed. Reopen Accounts.");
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

export async function readSuppliers(search = "", after?: SupplierList["cursor"], state: "active" | "archived" = "active"): Promise<SupplierList> {
  const result = await readParty({ kind: "SUPPLIER", state, search, ...(after ? { after } : {}) }) as SupplierList | null;
  if (!result || !Array.isArray(result.rows) || typeof result.hasMore !== "boolean" || !result.summary || !result.asOf ||
      (result.hasMore && (!result.cursor?.id || typeof result.cursor.name !== "string"))) throw new Error("Supplier balances could not be verified.");
  const ids = new Set<string>();
  for (const row of result.rows) {
    verifySupplier(row);
    if (ids.has(row.id)) throw new Error("Duplicate supplier account returned.");
    ids.add(row.id);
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

function verifySupplier(row: SupplierBalance) {
  if (!row?.id || row.kind !== "SUPPLIER" || typeof row.name !== "string" ||
      typeof row.active !== "boolean" || !Number.isInteger(row.version)) throw new Error("Supplier account could not be verified.");
  verifyAmount(row.dueMinor); verifyAmount(row.advanceMinor); verifyAmount(row.overdueMinor);
}

export interface SupplierOpening {
  name: string; phone: string; notes: string; openingMinor: string;
  openingDirection: "DUE" | "ADVANCE"; date: string;
}

/** Opening obligations do not post cash or change operating profit. */
export async function createSupplier(operation: string, input: SupplierOpening): Promise<SupplierBalance> {
  return manageSupplier(operation, "CREATE", { ...input, kind: "SUPPLIER" });
}

export type SupplierAction = "CREATE" | "EDIT" | "ARCHIVE" | "RESTORE";
export async function manageSupplier(operation: string, action: SupplierAction, input: Record<string, string | number>): Promise<SupplierBalance> {
  let principal;
  try { principal = await verifiedPrincipal(); }
  catch (error) { throw new CustomerCreditError(error instanceof Error ? error.message : "Verify your session.", false); }
  if (!isCurrentSecurityPrincipal(principal)) throw new CustomerCreditError("The active workspace changed.", false);
  const { data, error } = await getSupabaseClient().rpc("party_write", {
    p_org: principal.organizationId, p_operation: operation, p_action: action,
    p_data: { ...input, kind: "SUPPLIER" },
  });
  if (error) throw new CustomerCreditError(error.message || "Supplier creation could not be confirmed.", !/^[0-9A-Z]{5}$/.test(error.code || ""));
  if (!isCurrentSecurityPrincipal(principal)) throw new CustomerCreditError("The active workspace changed. Check the original operation.", true);
  try {
    verifySupplier(data as SupplierBalance);
    if (action !== "CREATE" && (data as SupplierBalance).id !== input.partyId) throw new Error("Wrong supplier.");
  }
  catch { throw new CustomerCreditError("Supplier creation could not be verified. Check the original operation.", true); }
  window.dispatchEvent(new Event(LOCAL_LEDGER_CHANGE_EVENT));
  return data as SupplierBalance;
}

export interface SupplierDocument {
  id: string; kind: string; amountMinor: string; remainingMinor: string;
  date: string; dueDate: string | null; reference: string; note: string; voidedAt: string | null; stockLinked?: boolean;
}
export interface SupplierPayment {
  id: string; amountMinor: string; remainingMinor: string; date: string;
  opening: boolean; reference: string; note: string; accountName: string | null; voidedAt: string | null; stockDocumentId?: string | null;
}
type HistoryCursor = { at: string; id: string };
export interface SupplierStatement {
  contact: SupplierBalance; documents: SupplierDocument[]; payments: SupplierPayment[];
  documentsMore: boolean; paymentsMore: boolean; documentsCursor: HistoryCursor | null; paymentsCursor: HistoryCursor | null; asOf: string;
}
export async function readSupplierStatement(id: string, after: { documentsAfter?: HistoryCursor; paymentsAfter?: HistoryCursor } = {}): Promise<SupplierStatement> {
  const data = await readParty({ kind: "SUPPLIER", partyId: id, ...after }) as SupplierStatement | null;
  if (!data || data.contact?.id !== id || !Array.isArray(data.documents) || !Array.isArray(data.payments) ||
      (data.documentsMore && !data.documentsCursor?.id) || (data.paymentsMore && !data.paymentsCursor?.id)) {
    throw new Error("Supplier statement could not be verified.");
  }
  verifySupplier(data.contact);
  for (const row of [...data.documents, ...data.payments]) {
    if (!row.id || typeof row.date !== "string") throw new Error("Supplier statement entry could not be verified.");
    verifyAmount(row.amountMinor); verifyAmount(row.remainingMinor);
    if (BigInt(row.remainingMinor) > BigInt(row.amountMinor)) throw new Error("Supplier statement entry could not be reconciled.");
  }
  return data;
}

export type SupplierPostingAction = "BILL" | "PAY" | "BORROW" | "VOID_DOCUMENT" | "VOID_PAYMENT";
export async function postSupplierCredit(operation: string, action: SupplierPostingAction, input: Record<string, string>): Promise<SupplierBalance> {
  let principal;
  try { principal = await verifiedPrincipal(); }
  catch (error) { throw new CustomerCreditError(error instanceof Error ? error.message : "Verify your session.", false); }
  if (!isCurrentSecurityPrincipal(principal)) throw new CustomerCreditError("The active workspace changed.", false);
  const { data, error } = await getSupabaseClient().rpc("supplier_credit_write", { p_operation: operation, p_action: action, p_data: input });
  if (error) throw new CustomerCreditError(error.message || "Supplier posting could not be confirmed.", !/^[0-9A-Z]{5}$/.test(error.code || ""));
  if (!isCurrentSecurityPrincipal(principal)) throw new CustomerCreditError("The active workspace changed. Check the original posting.", true);
  try {
    if (data?.organizationId !== principal.organizationId || data?.operation !== operation || data?.supplier?.id !== input.supplierId) throw new Error("Wrong acknowledgement.");
    verifySupplier(data.supplier as SupplierBalance);
  } catch { throw new CustomerCreditError("Supplier posting could not be verified. Check the original reference.", true); }
  window.dispatchEvent(new Event(LOCAL_LEDGER_CHANGE_EVENT));
  return data.supplier as SupplierBalance;
}

import { getSecurityPrincipal, isCurrentSecurityPrincipal } from "../lib/security";
import { getSupabaseClient } from "../lib/supabase";
import { requireAuthoritativeCloudRead } from "./ledgerReadPolicy";

export interface LedgerAccountCode {
  accountNumber: string;
  name: string;
  kind: string;
  scope: "money" | "money_control" | "receivable" | "payable" | "control";
  parentNumber: string | null;
  active: boolean;
  sourceId: string | null;
}
export interface AccountLedgerRow {
  id: string; date: string; description: string; source: string; sourceId: string;
  party: string | null; partyNumber: string | null;
  debitNumber: string; debitName: string; creditNumber: string; creditName: string;
  debitMinor: string; creditMinor: string; balanceMinor: string;
}
export interface AccountLedgerPage {
  organizationId: string; account: LedgerAccountCode; from: string; to: string;
  openingMinor: string; debitMinor: string; creditMinor: string; closingMinor: string;
  count: number; rows: AccountLedgerRow[]; hasMore: boolean; cursor: string | null; revision: string;
}
export interface AccountLedgerQuery { accountNumber: string; from: string; to: string }
interface Catalog { organizationId: string; accounts: LedgerAccountCode[]; hasMore: boolean }

function invalid(): never { throw new Error("The account ledger could not be verified. Generate it again."); }
function amount(value: unknown): bigint {
  if (typeof value !== "string" || !/^-?\d+$/.test(value)) return invalid();
  return BigInt(value);
}
function validAccount(a: LedgerAccountCode) {
  if (!a || !/^\d{4}(?:-\d{6,})?$/.test(a.accountNumber) || typeof a.name !== "string" || !a.name ||
    !["Asset","Liability","Equity","Income","Expense","Review"].includes(a.kind) ||
    !["money","money_control","receivable","payable","control"].includes(a.scope) ||
    typeof a.active !== "boolean") invalid();
}
async function queryLedger(query: Record<string, unknown>) {
  const principal = getSecurityPrincipal();
  await requireAuthoritativeCloudRead(principal,"account ledgers");
  if (!principal || !isCurrentSecurityPrincipal(principal) || !["OWNER","MANAGER"].includes(principal.role)) {
    throw new Error("Active owner or manager access required.");
  }
  const { data,error } = await getSupabaseClient().rpc("simple_account_ledger",{p_query:query}).abortSignal(AbortSignal.timeout(20_000));
  if (error?.code === "PGRST202") throw new Error("Account ledgers are not installed in this database yet. Apply the pending database migrations, then retry. No data was changed.");
  if (error) throw new Error(error.message || "The account ledger is unavailable.");
  if (!isCurrentSecurityPrincipal(principal) || !data || data.organizationId !== principal.organizationId) invalid();
  return data;
}
export async function readAccountCatalog(search = ""): Promise<Catalog> {
  const data=await queryLedger({mode:"catalog",search}) as Catalog;
  if (!Array.isArray(data.accounts) || typeof data.hasMore!=="boolean") invalid();
  const codes=new Set<string>();
  for (const a of data.accounts) {
    validAccount(a);
    if (codes.has(a.accountNumber)) invalid();
    codes.add(a.accountNumber);
  }
  return data;
}
export async function readAccountLedger(query: AccountLedgerQuery, previous?: AccountLedgerPage): Promise<AccountLedgerPage> {
  if (previous && (!previous.hasMore || !previous.cursor || previous.account.accountNumber!==query.accountNumber ||
      (query.from || "0001-01-01")!==previous.from || query.to!==previous.to)) invalid();
  const data=await queryLedger({mode:"ledger",...query,...(previous ? {after:previous.cursor,revision:previous.revision} : {})}) as AccountLedgerPage;
  validAccount(data.account);
  if (data.account.accountNumber!==query.accountNumber || data.from!==(query.from||"0001-01-01") || data.to!==query.to ||
      !Number.isSafeInteger(data.count) || data.count<0 || !Array.isArray(data.rows) || data.rows.length>100 ||
      typeof data.revision!=="string" || typeof data.hasMore!=="boolean" ||
      (data.hasMore && (!data.cursor || data.rows.length!==100 || data.cursor!==data.rows.at(-1)?.id)) ||
      (previous && (previous.revision!==data.revision || previous.organizationId!==data.organizationId))) invalid();
  const opening=amount(data.openingMinor), debit=amount(data.debitMinor), credit=amount(data.creditMinor), closing=amount(data.closingMinor);
  if (debit<0n || credit<0n || opening+debit-credit!==closing) invalid();
  if (previous && (previous.openingMinor!==data.openingMinor || previous.debitMinor!==data.debitMinor ||
      previous.creditMinor!==data.creditMinor || previous.closingMinor!==data.closingMinor || previous.count!==data.count)) invalid();
  const rows=previous ? [...previous.rows,...data.rows] : data.rows;
  let running=opening, totalDebit=0n,totalCredit=0n;
  const ids=new Set<string>();
  for (const row of rows) {
    const d=amount(row.debitMinor),c=amount(row.creditMinor);
    if (!row.id || ids.has(row.id) || typeof row.date!=="string" || row.date<data.from || row.date>data.to ||
        typeof row.description!=="string" || !row.debitNumber || !row.creditNumber || d<0n || c<0n || (d===0n&&c===0n)) invalid();
    ids.add(row.id);running+=d-c;totalDebit+=d;totalCredit+=c;
    if (running!==amount(row.balanceMinor)) invalid();
  }
  if (rows.length>data.count || totalDebit>debit || totalCredit>credit ||
      (data.hasMore ? rows.length>=data.count : rows.length!==data.count || running!==closing || totalDebit!==debit || totalCredit!==credit)) invalid();
  return {...data,rows};
}
/** Format exact signed minor units without a floating-point conversion. */
export function ledgerAmount(value: string, balance=false): string {
  const n=amount(value), absolute=n<0n?-n:n;
  const whole=new Intl.NumberFormat("en-PK").format(absolute/100n);
  const fraction=String(absolute%100n).padStart(2,"0");
  const formatted="Rs "+whole+(fraction==="00"?"":"."+fraction);
  return balance && n!==0n ? formatted+(n<0n?" Cr":" Dr") : (n<0n?"−":"")+formatted;
}

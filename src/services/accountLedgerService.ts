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
export type StatementAccountKind = "Asset" | "Liability" | "Equity" | "Income" | "Expense" | "Review";
interface StatementMovement {
  openingMinor: string; debitMinor: string; creditMinor: string; closingMinor: string;
}
export interface StatementAccount extends StatementMovement {
  accountNumber: string; name: string; kind: StatementAccountKind;
}
export interface FinancialStatements {
  organizationId: string; from: string; to: string; categoryReviewCount: number;
  accounts: StatementAccount[];
  trial: StatementMovement;
  income: { incomeMinor: string; expenseMinor: string; netMinor: string };
  position: { assetMinor: string; liabilityMinor: string; equityMinor: string; retainedResultMinor: string; reviewMinor: string };
}
export interface StatementPeriod { from: string; to: string }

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
async function queryLedger(query: Record<string, unknown>, rpc: "simple_account_ledger" | "shop_financial_statements" = "simple_account_ledger") {
  const principal = getSecurityPrincipal();
  await requireAuthoritativeCloudRead(principal,"account ledgers");
  if (!principal || !isCurrentSecurityPrincipal(principal) || !["OWNER","MANAGER"].includes(principal.role)) {
    throw new Error("Active owner or manager access required.");
  }
  const { data,error } = await getSupabaseClient().rpc(rpc,{p_query:query}).abortSignal(AbortSignal.timeout(20_000));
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
export async function readFinancialStatements(period: StatementPeriod): Promise<FinancialStatements> {
  const data=await queryLedger({from:period.from,to:period.to},"shop_financial_statements") as FinancialStatements;
  if (data.from!==period.from || data.to!==period.to || !Array.isArray(data.accounts) ||
      !Number.isSafeInteger(data.categoryReviewCount) || data.categoryReviewCount<0 ||
      !data.trial || !data.income || !data.position) invalid();

  const balances: Record<StatementAccountKind,bigint>={Asset:0n,Liability:0n,Equity:0n,Income:0n,Expense:0n,Review:0n};
  const codes=new Set<string>();
  let opening=0n,debits=0n,credits=0n,closing=0n,income=0n,expense=0n;
  for(const account of data.accounts) {
    if (!account || !/^\d{4}(?:-\d{6,})?$/.test(account.accountNumber) ||
        codes.has(account.accountNumber) || typeof account.name!=="string" || !account.name ||
        !Object.hasOwn(balances,account.kind)) invalid();
    codes.add(account.accountNumber);
    const start=amount(account.openingMinor), debit=amount(account.debitMinor);
    const credit=amount(account.creditMinor), end=amount(account.closingMinor);
    if (debit<0n || credit<0n || start+debit-credit!==end) invalid();
    opening+=start;debits+=debit;credits+=credit;closing+=end;
    balances[account.kind]+=end;
    if(account.kind==="Income") income+=credit-debit;
    if(account.kind==="Expense") expense+=debit-credit;
  }
  const trial=data.trial, profit=data.income, position=data.position;
  const retained=-balances.Income-balances.Expense;
  if (opening!==0n || closing!==0n || debits!==credits ||
      amount(trial.openingMinor)!==opening || amount(trial.debitMinor)!==debits ||
      amount(trial.creditMinor)!==credits || amount(trial.closingMinor)!==closing ||
      amount(profit.incomeMinor)!==income || amount(profit.expenseMinor)!==expense ||
      amount(profit.netMinor)!==income-expense ||
      amount(position.assetMinor)!==balances.Asset || amount(position.liabilityMinor)!==-balances.Liability ||
      amount(position.equityMinor)!==-balances.Equity || amount(position.retainedResultMinor)!==retained ||
      amount(position.reviewMinor)!==-balances.Review ||
      balances.Asset!==-balances.Liability-balances.Equity+retained-balances.Review) invalid();
  return data;
}
/** Format exact signed minor units without a floating-point conversion. */
export function ledgerAmount(value: string, balance=false): string {
  const n=amount(value), absolute=n<0n?-n:n;
  const whole=new Intl.NumberFormat("en-PK").format(absolute/100n);
  const fraction=String(absolute%100n).padStart(2,"0");
  const formatted="Rs "+whole+(fraction==="00"?"":"."+fraction);
  return balance && n!==0n ? formatted+(n<0n?" Cr":" Dr") : (n<0n?"−":"")+formatted;
}

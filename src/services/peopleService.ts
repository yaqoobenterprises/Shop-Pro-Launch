import { getSecurityPrincipal, isCurrentSecurityPrincipal } from "../lib/security";
import { getSupabaseClient } from "../lib/supabase";
import { LOCAL_LEDGER_CHANGE_EVENT } from "../lib/ledgerRefresh";
import type { CreditCustomer } from "../types/customerCredit";
import type { SupplierBalance } from "./partyBalanceService";
import { CustomerCreditError } from "./customerCreditService";
import { requireAuthoritativeCloudRead } from "./ledgerReadPolicy";

export interface ShopPerson {
  id: string; name: string; phone: string; notes: string; active: boolean; version: number;
  receivable: CreditCustomer | null; payable: SupplierBalance | null;
}
export interface PeoplePage {
  organizationId: string; revision: string; people: ShopPerson[];
  hasMore: boolean; cursor: { name: string; id: string } | null;
}
export type PersonAction = "CREATE" | "EDIT" | "ARCHIVE" | "RESTORE" |
  "SALE" | "BILL" | "BORROW" | "PAY" | "LEND" | "RECEIVE" | "VOID_DOCUMENT" | "VOID_PAYMENT";
export interface PersonRequest { action: PersonAction; data: Record<string,string> }
export interface PersonReceipt {
  organizationId: string; operation: string; person?: ShopPerson; personId?: string;
  customer?: CreditCustomer; supplier?: SupplierBalance;
  documentId?: string | null; paymentId?: string | null;
}
export interface PersonStatement {
  organizationId: string; personId: string; revision: string; hasMore: boolean; cursor: string | null;
  rows: {id:string;date:string;sourceId:string;description:string;side:"receivable"|"payable";
    changeMinor:string;receivableMinor:string;payableMinor:string}[];
}

const stringValue = (value: unknown): value is string => typeof value === "string";
function verifyRole(role: CreditCustomer | SupplierBalance | null, kind: "CUSTOMER" | "SUPPLIER") {
  return role === null || (role?.kind === kind && Boolean(role.id) &&
    /^\d{4}-\d{6,}$/.test(role.accountNumber) && [role.dueMinor,role.advanceMinor,role.overdueMinor]
      .every(value => stringValue(value) && /^\d+$/.test(value)));
}
function verifyPerson(person: ShopPerson | undefined): person is ShopPerson {
  return Boolean(person?.id && person.name && stringValue(person.phone) && stringValue(person.notes) &&
    typeof person.active === "boolean" && Number.isSafeInteger(person.version) && person.version>0 &&
    verifyRole(person.receivable,"CUSTOMER") && verifyRole(person.payable,"SUPPLIER"));
}
async function principalForPeople() {
  const principal=getSecurityPrincipal();
  await requireAuthoritativeCloudRead(principal,"People");
  if (!principal || !isCurrentSecurityPrincipal(principal) || !["OWNER","MANAGER"].includes(principal.role))
    throw new Error("Active owner or manager access required.");
  return principal;
}
async function read(query: Record<string,unknown>,rpc:"people_read"|"people_statement"="people_read") {
  const principal=await principalForPeople();
  const {data,error}=await getSupabaseClient().rpc(rpc,{p_query:query}).abortSignal(AbortSignal.timeout(15_000));
  if(error) throw new Error(error.message || "People could not be loaded.");
  if(!isCurrentSecurityPrincipal(principal) || data?.organizationId!==principal.organizationId ||
    !stringValue(data.revision)) throw new Error("The People response could not be verified.");
  return data;
}
export async function readPeople(search="",state:"active"|"archived"="active",previous?: PeoplePage): Promise<PeoplePage> {
  const page=await read({search,state,...(previous?.cursor ? {after:previous.cursor,revision:previous.revision} : {})}) as PeoplePage;
  if(!Array.isArray(page.people) || page.people.length>50 || !page.people.every(verifyPerson) ||
    new Set(page.people.map(person=>person.id)).size!==page.people.length ||
    typeof page.hasMore!=="boolean" || (page.hasMore && (!page.cursor?.id || !stringValue(page.cursor.name))) ||
    (previous && (page.revision!==previous.revision || page.organizationId!==previous.organizationId)))
    throw new Error("The People list could not be verified.");
  return page;
}
export async function readPerson(personId: string): Promise<ShopPerson> {
  const {person}=await read({personId});
  if(!verifyPerson(person) || ![person.id,person.receivable?.id,person.payable?.id].includes(personId))
    throw new Error("The person could not be verified.");
  return person;
}
export async function readPersonStatement(personId:string,previous?:PersonStatement):Promise<PersonStatement> {
  if(previous && (!previous.hasMore || previous.personId!==personId || !previous.cursor)) throw new Error("Choose a valid statement page.");
  const result=await read({personId,...(previous ? {after:previous.cursor,revision:previous.revision} : {})},"people_statement") as PersonStatement;
  const invalid=()=>new Error("The person statement could not be verified.");
  if(result.personId!==personId || !Array.isArray(result.rows) || result.rows.length>50 ||
    typeof result.hasMore!=="boolean" || (result.hasMore && (result.rows.length!==50 || result.cursor!==result.rows.at(-1)?.id)) ||
    (previous && (result.revision!==previous.revision || result.organizationId!==previous.organizationId))) throw invalid();
  const rows=previous ? [...previous.rows,...result.rows] : result.rows;
  const ids=new Set<string>();
  const signedAmount=(value:unknown)=>stringValue(value) && /^-?\d+$/.test(value);
  for(const [index,row] of rows.entries()) {
    if(!row?.id || ids.has(row.id) || !stringValue(row.description) || !/^\d{4}-\d{2}-\d{2}$/.test(row.date) ||
      !["receivable","payable"].includes(row.side) || ![row.changeMinor,row.receivableMinor,row.payableMinor].every(signedAmount)) throw invalid();
    ids.add(row.id);
    const newer=rows[index-1];
    if(newer && (row.date>newer.date ||
      BigInt(newer.receivableMinor)-BigInt(row.receivableMinor)!==(newer.side==="receivable" ? BigInt(newer.changeMinor) : 0n) ||
      BigInt(newer.payableMinor)-BigInt(row.payableMinor)!==(newer.side==="payable" ? BigInt(newer.changeMinor) : 0n))) throw invalid();
  }
  const first=rows.at(-1);
  if(!result.hasMore && first && (BigInt(first.receivableMinor)!==(first.side==="receivable" ? BigInt(first.changeMinor) : 0n) ||
    BigInt(first.payableMinor)!==(first.side==="payable" ? BigInt(first.changeMinor) : 0n))) throw invalid();
  return {...result,rows};
}
export async function postPerson(operation: string, request: PersonRequest): Promise<PersonReceipt> {
  let principal;
  try { principal=await principalForPeople(); }
  catch(failure) { throw new CustomerCreditError(failure instanceof Error ? failure.message : "Connect to post this entry.",false); }
  const {data,error}=await getSupabaseClient().rpc("people_write",{
    p_operation:operation,p_action:request.action,p_data:request.data,
  });
  if(error) throw new CustomerCreditError(error.message || "The posting could not be confirmed.",!/^[0-9A-Z]{5}$/.test(error.code || ""));
  const receipt=data as PersonReceipt | null;
  const profileAction=["CREATE","EDIT","ARCHIVE","RESTORE"].includes(request.action);
  const personId=profileAction ? receipt?.person?.id : receipt?.personId;
  const side=receipt?.customer ? "CUSTOMER" : "SUPPLIER";
  const role=receipt?.customer ?? receipt?.supplier;
  const expectedSide=["SALE","RECEIVE","LEND"].includes(request.action) ? "CUSTOMER" :
    ["BILL","PAY","BORROW"].includes(request.action) ? "SUPPLIER" : request.data.side==="customer" ? "CUSTOMER" : "SUPPLIER";
  if (!isCurrentSecurityPrincipal(principal) || receipt?.organizationId!==principal.organizationId ||
    receipt.operation!==operation || !personId || (request.data.personId && personId!==request.data.personId) ||
    (profileAction ? !verifyPerson(receipt.person) : !role || side!==expectedSide || !verifyRole(role,side))) {
    throw new CustomerCreditError("The posting could not be verified. Check the original posting.",true);
  }
  window.dispatchEvent(new Event(LOCAL_LEDGER_CHANGE_EVENT));
  return receipt;
}

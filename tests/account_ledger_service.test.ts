import { beforeEach, describe, expect, it, vi } from "vitest";
import { setSecurityPrincipal } from "../src/lib/security";
import { ledgerAmount, readAccountCatalog, readAccountLedger, readFinancialStatements, type AccountLedgerPage } from "../src/services/accountLedgerService";
const mocks=vi.hoisted(()=>({authorize:vi.fn(),rpc:vi.fn(),result:vi.fn()}));
vi.mock("../src/services/ledgerReadPolicy",()=>({requireAuthoritativeCloudRead:mocks.authorize}));
vi.mock("../src/lib/supabase",()=>({getSupabaseClient:()=>({rpc:mocks.rpc})}));
const owner={id:"owner",organizationId:"shop",role:"OWNER" as const,fullName:"Owner"};
const account={accountNumber:"1100-000001",name:"Ahmed",kind:"Asset",scope:"receivable" as const,parentNumber:"1100",active:true,sourceId:"party"};
const query={accountNumber:account.accountNumber,from:"2026-01-01",to:"2026-01-10"};
const row={id:"receipt",date:"2026-01-10",description:"Payment received",source:"party",sourceId:"receipt",party:"Ahmed",partyNumber:account.accountNumber,debitNumber:"1010-000001",debitName:"Cash",creditNumber:"1100",creditName:"Receivables",debitMinor:"0",creditMinor:"2000",balanceMinor:"3000"};
const page:AccountLedgerPage={organizationId:"shop",account,from:query.from,to:query.to,openingMinor:"5000",debitMinor:"0",creditMinor:"2000",closingMinor:"3000",count:1,rows:[row],hasMore:false,cursor:null,revision:"1:abc"};
const response=(data:unknown)=>mocks.result.mockResolvedValue({data,error:null});
beforeEach(()=>{
  vi.resetAllMocks();
  setSecurityPrincipal(null);setSecurityPrincipal(owner);
  mocks.authorize.mockResolvedValue(undefined);
  mocks.rpc.mockReturnValue({abortSignal:mocks.result});response(page);
});
describe("verified account-ledger reads",()=>{
  it("retains stable account codes and sends the scoped RPC query",async()=>{
    response({organizationId:"shop",accounts:[account],hasMore:false});
    expect((await readAccountCatalog("Ahmed")).accounts).toEqual([account]);
    expect(mocks.rpc).toHaveBeenCalledWith("simple_account_ledger",{p_query:{mode:"catalog",search:"Ahmed"}});
    response(page);expect(await readAccountLedger(query)).toEqual(page);
  });
  it("explains a database that does not yet have the ledger migration", async () => {
    mocks.result.mockResolvedValueOnce({ data: null, error: { code: "PGRST202", message: "Function not in schema cache" } });
    await expect(readAccountCatalog()).rejects.toThrow(/pending database migrations/);
  });
  it("rejects invalid arithmetic and cross-shop responses",async()=>{
    response({...page,closingMinor:"3001"});await expect(readAccountLedger(query)).rejects.toThrow(/verified/);
    response({...page,rows:[{...row,balanceMinor:"3001"}]});await expect(readAccountLedger(query)).rejects.toThrow(/verified/);
    response({...page,organizationId:"other"});await expect(readAccountLedger(query)).rejects.toThrow(/verified/);
  });
  it("blocks cashiers and discards data after the identity changes",async()=>{
    setSecurityPrincipal({...owner,role:"CASHIER"});
    await expect(readAccountCatalog()).rejects.toThrow(/owner or manager/);expect(mocks.rpc).not.toHaveBeenCalled();
    setSecurityPrincipal(owner);
    mocks.result.mockImplementation(async()=>{setSecurityPrincipal(null);return{data:page,error:null};});
    await expect(readAccountLedger(query)).rejects.toThrow(/verified/);
  });
  it("requires complete page totals and stable revision across pagination",async()=>{
    const rows=Array.from({length:100},(_,i)=>({...row,id:String(i),creditMinor:"1",balanceMinor:String(5000-i-1)}));
    const first={...page,count:101,creditMinor:"101",closingMinor:"4899",hasMore:true,cursor:"99",rows};
    response(first);const previous=await readAccountLedger(query);
    const last={...first,rows:[{...row,id:"100",creditMinor:"1",balanceMinor:"4899"}],hasMore:false,cursor:null};
    response({...last,revision:"changed"});await expect(readAccountLedger(query,previous)).rejects.toThrow(/verified/);
    response(last);expect((await readAccountLedger(query,previous)).rows).toHaveLength(101);
    response({...last,rows:[]});await expect(readAccountLedger(query,previous)).rejects.toThrow(/verified/);
  });
  it("formats exact paisa with correct debit and credit direction",()=>{
    expect(ledgerAmount("-123456",true)).toBe("Rs 1,234.56 Cr");
    expect(ledgerAmount("900719925474099312",true)).toBe("Rs 9,007,199,254,740,993.12 Dr");
    expect(ledgerAmount("0",true)).toBe("Rs 0");
  });
  it("verifies exact statement rows, totals and the accounting equation",async()=>{
    const amount="900719925474099312";
    const zero="0";
    const statement={
      organizationId:"shop",from:query.from,to:query.to,categoryReviewCount:0,
      accounts:[
        {accountNumber:"1010-000001",name:"Cash",kind:"Asset",openingMinor:zero,debitMinor:amount,creditMinor:zero,closingMinor:amount},
        {accountNumber:"4000",name:"Sales",kind:"Income",openingMinor:zero,debitMinor:zero,creditMinor:amount,closingMinor:"-"+amount},
      ],
      trial:{openingMinor:zero,debitMinor:amount,creditMinor:amount,closingMinor:zero},
      income:{incomeMinor:amount,expenseMinor:zero,netMinor:amount},
      position:{assetMinor:amount,liabilityMinor:zero,equityMinor:zero,retainedResultMinor:amount,reviewMinor:zero},
    };
    response(statement);
    expect(await readFinancialStatements({from:query.from,to:query.to})).toEqual(statement);
    expect(mocks.rpc).toHaveBeenCalledWith("shop_financial_statements",{p_query:{from:query.from,to:query.to}});
    response({...statement,income:{...statement.income,netMinor:"1"}});
    await expect(readFinancialStatements(query)).rejects.toThrow(/verified/);
    response({...statement,accounts:[statement.accounts[0],statement.accounts[0]]});
    await expect(readFinancialStatements(query)).rejects.toThrow(/verified/);
    response({...statement,organizationId:"other"});
    await expect(readFinancialStatements(query)).rejects.toThrow(/verified/);
  });
});

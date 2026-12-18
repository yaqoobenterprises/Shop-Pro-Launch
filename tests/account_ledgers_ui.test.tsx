import React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountLedgers } from "../src/components/accounts/AccountLedgers";
import { AccountChartWorkspace } from "../src/components/accounts/AccountChart";
import type { AccountLedgerPage, LedgerAccountCode } from "../src/services/accountLedgerService";
const mock=vi.hoisted(()=>({catalog:vi.fn(),ledger:vi.fn(),startPersonEntry:vi.fn(),openAccountLedger:vi.fn()}));
vi.mock("../src/services/accountLedgerService",async(importOriginal)=>{
  const original=await importOriginal<typeof import("../src/services/accountLedgerService")>();
  return {...original,readAccountCatalog:mock.catalog,readAccountLedger:mock.ledger};
});
vi.mock("../src/hooks/useBusinessDate",()=>({useBusinessDate:()=>"2026-12-18"}));
vi.mock("../src/hooks/useLedgerRefresh",()=>({useLedgerRefresh:()=>{}}));
vi.mock("../src/components/layout/WorkspacePageHeader",()=>({WorkspacePageHeader:()=> <h1>Accounts</h1>}));
vi.mock("../src/context/AuthContext",()=>({useAuth:()=>({user:{id:"owner",organization_id:"shop",role:"OWNER"},isDemoMode:false})}));
vi.mock("../src/context/AppContext",()=>({useApp:()=>({setCurrentView:vi.fn(),startPersonEntry:mock.startPersonEntry,openAccountLedger:mock.openAccountLedger})}));
const account:LedgerAccountCode={accountNumber:"1100-000001",name:"Ahmed",kind:"Asset",scope:"receivable",active:true,parentNumber:"1100",sourceId:"party"};
const control:LedgerAccountCode={accountNumber:"1100",name:"Accounts receivable",kind:"Asset",scope:"control",active:true,parentNumber:null,sourceId:null};
const page:AccountLedgerPage={organizationId:"shop",account,from:"0001-01-01",to:"2026-12-18",openingMinor:"0",debitMinor:"150000",creditMinor:"50000",closingMinor:"100000",count:2,hasMore:false,cursor:null,revision:"1",rows:[
  {id:"sale",date:"2026-12-17",description:"Credit sale",source:"Sale",sourceId:"sale",party:"Ahmed",partyNumber:account.accountNumber,debitNumber:"1100",debitName:"Accounts receivable",creditNumber:"4000",creditName:"Credit sales",debitMinor:"150000",creditMinor:"0",balanceMinor:"150000"},
  {id:"receipt",date:"2026-12-18",description:"Payment received",source:"Payment",sourceId:"receipt",party:"Ahmed",partyNumber:account.accountNumber,debitNumber:"1010-000001",debitName:"Cash",creditNumber:"1100",creditName:"Accounts receivable",debitMinor:"0",creditMinor:"50000",balanceMinor:"100000"}
]};
beforeEach(()=>{vi.resetAllMocks();mock.catalog.mockResolvedValue({organizationId:"shop",accounts:[control,account],hasMore:false});mock.ledger.mockResolvedValue(page);});
afterEach(cleanup);
describe("account ledger workspace",()=>{
  it("opens General Ledger from a distinct grouped chart, keeping the chart read-only",async()=>{
    const view=render(<AccountChartWorkspace/>);
    const chart=await screen.findByRole("region",{name:"Chart of Accounts"});
    await within(chart).findByRole("button",{name:/Ahmed/});
    expect(within(chart).getByRole("heading",{name:"Assets"})).toBeInTheDocument();
    fireEvent.click(within(chart).getByRole("button",{name:/Ahmed/}));
    expect(mock.openAccountLedger).toHaveBeenCalledWith({number:account.accountNumber});
    expect(mock.ledger).not.toHaveBeenCalled();
    view.unmount();
    render(<AccountLedgers organizationId="shop" initialNumber={account.accountNumber} canSettle/>);
    expect(await screen.findByRole("region",{name:"Account ledger"})).toBeInTheDocument();
    expect(mock.ledger).toHaveBeenCalledWith({accountNumber:account.accountNumber,from:"",to:"2026-12-18"},undefined);
    fireEvent.click(screen.getByRole("button",{name:"Receive payment"}));
    expect(mock.startPersonEntry).toHaveBeenCalledWith({personId:"party",action:"RECEIVE"});
    expect(screen.queryByRole("region",{name:"Chart of Accounts"})).toBeNull();
  });
  it("generates by stable code, shows debit/credit and clears old results when changing accounts",async()=>{
    render(<AccountLedgers organizationId="shop"/>);
    await screen.findByRole("option",{name:/1100-000001 · Ahmed/});
    fireEvent.change(screen.getByLabelText("Account"),{target:{value:account.accountNumber}});
    fireEvent.click(screen.getByRole("button",{name:"View ledger"}));
    const ledger=await screen.findByRole("region",{name:"Account ledger"});
    expect(within(ledger).getByText("Closing balance").nextElementSibling).toHaveTextContent("Rs 1,000 Dr");
    expect(within(ledger).getByRole("columnheader",{name:"Debit account"})).toBeInTheDocument();
    expect(within(ledger).getByText("Payment received")).toBeInTheDocument();
    expect(mock.ledger).toHaveBeenCalledWith({accountNumber:account.accountNumber,from:"",to:"2026-12-18"},undefined);
    fireEvent.change(screen.getByLabelText("Account"),{target:{value:control.accountNumber}});
    expect(screen.queryByRole("region",{name:"Account ledger"})).toBeNull();
  });
  it("opens a ledger from an individual account card and handles failed generation without stale balances",async()=>{
    render(<AccountLedgers organizationId="shop" initialSourceId="party"/>);
    await screen.findByRole("region",{name:"Account ledger"});
    expect(mock.catalog).toHaveBeenCalledWith("party");
    mock.ledger.mockRejectedValueOnce(new Error("Ledger changed. Generate it again."));
    fireEvent.click(screen.getByRole("button",{name:"View ledger"}));
    await waitFor(()=>expect(screen.getByRole("alert")).toHaveTextContent("Ledger changed."));
    expect(screen.queryByRole("region",{name:"Account ledger"})).toBeNull();
  });
});

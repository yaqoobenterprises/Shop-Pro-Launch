import React from "react";
import { afterEach,beforeEach,describe,expect,it,vi } from "vitest";
import { cleanup,fireEvent,render,screen,waitFor } from "@testing-library/react";
import { AVATARS,randomAvatar,validAvatarChoice } from "../src/lib/avatarLibrary";
import { cropRectangle } from "../src/lib/avatarCrop";
import { saveBusinessFields,requestLoginEmailChange,validateBusiness } from "../src/services/businessProfileService";
import { syncVerifiedAuthProfile } from "../src/services/profileService";
import { getSupabaseClient } from "../src/lib/supabase";
import { setSecurityPrincipal } from "../src/lib/security";
import { ProfileSettingsSection } from "../src/components/settings/ProfileSettingsSection";
import { BusinessIdentityContext } from "../src/context/BusinessIdentityContext";
import { TransactionPrintReceipt } from "../src/components/common/TransactionPrintReceipt";
import { buildReportsWorkbook } from "../src/components/reports/buildReportsWorkbook";
import type { Organization,UserProfile } from "../src/types";
import type { Transaction } from "../src/types/ledger";
const mock=vi.hoisted(()=>({getUser:vi.fn(),assurance:vi.fn(),updateUser:vi.fn(),from:vi.fn(),updateLocal:vi.fn(),updateProfile:vi.fn(),saveBusinessProfile:vi.fn()}));
vi.mock("../src/lib/supabase",()=>({getSupabaseClient:()=>({auth:{getUser:mock.getUser,mfa:{getAuthenticatorAssuranceLevel:mock.assurance},updateUser:mock.updateUser},from:mock.from})}));
vi.mock("../src/services/sqliteRepository",()=>({sqliteRepository:{updateOrganization:mock.updateLocal}}));
const owner:UserProfile={id:"owner",email:"login@example.com",full_name:"Owner",role:"OWNER",organization_id:"shop",is_active:true,created_at:""};
const org:Organization={id:"shop",name:"Example Shop",owner_name:"Owner",email:"contact@example.com",phone:"+92 300 1234567",address:"Karachi",currency:"PKR",currency_symbol:"Rs",country:"Pakistan",timezone:"Asia/Karachi",business_category:"Printing",tax_rate:0,tax_enabled:false,invoice_prefix:"SP",next_invoice_number:1,created_at:""};
let authUser=owner;
vi.mock("../src/context/AuthContext",()=>({useAuth:()=>({user:authUser,organization:org,isCloudAccount:true,isDemoMode:false,updateProfile:mock.updateProfile,saveBusinessProfile:mock.saveBusinessProfile})}));
const fields={name:" New Shop ",email:"contact@example.com",phone:"+92 300 1234567",address:"Karachi"};
beforeEach(()=>{vi.clearAllMocks();authUser=owner;setSecurityPrincipal(owner);mock.getUser.mockResolvedValue({data:{user:{id:owner.id,email:owner.email}},error:null});mock.assurance.mockResolvedValue({data:{currentLevel:"aal2",nextLevel:"aal2"},error:null});mock.updateUser.mockResolvedValue({error:null});mock.updateLocal.mockResolvedValue(undefined);mock.updateProfile.mockResolvedValue({success:true});mock.saveBusinessProfile.mockResolvedValue({success:true});});
afterEach(()=>{cleanup();setSecurityPrincipal(null);});
describe("Profile 2.0",()=>{
  it("validates business details without accepting identity fields or login-email changes",()=>{
    expect(validateBusiness({...fields,id:"other",role:"OWNER"} as typeof fields)).toEqual({...fields,name:"New Shop"});
    expect(()=>validateBusiness({...fields,email:"invalid"})).toThrow();
    expect(()=>validateBusiness({...fields,name:" "})).toThrow();
  });
  it("restricts cloud business writes to the owner's verified organization and mirrors only contact fields",async()=>{
    const result={data:{id:"shop",...fields,name:"New Shop"},error:null};
    const update=vi.fn(()=>({eq:vi.fn(()=>({select:vi.fn(()=>({maybeSingle:vi.fn().mockResolvedValue(result)}))}))}));
    mock.from.mockReturnValue({update});
    expect((await saveBusinessFields(owner,"shop",true,fields)).success).toBe(true);
    expect(mock.from).toHaveBeenCalledWith("organizations");
    expect(update).toHaveBeenCalledWith({...fields,name:"New Shop"});
    expect(mock.updateLocal).toHaveBeenCalledWith({id:"shop",...fields,name:"New Shop"});
    expect(mock.updateUser).not.toHaveBeenCalled();
    mock.from.mockClear();
    expect((await saveBusinessFields(owner,"other",true,fields)).success).toBe(false);
    const manager={...owner,role:"MANAGER" as const};setSecurityPrincipal(manager);
    expect((await saveBusinessFields(manager,"shop",true,fields)).success).toBe(false);
    expect(mock.from).not.toHaveBeenCalled();
  });
  it("does not save business changes when the cloud denies the update",async()=>{
    mock.from.mockReturnValue({update:()=>({eq:()=>({select:()=>({maybeSingle:async()=>({data:null,error:null})})})})});
    expect((await saveBusinessFields(owner,"shop",true,fields)).success).toBe(false);
    expect(mock.updateLocal).not.toHaveBeenCalled();
  });
  it("requests email changes only through verified Auth, and rejects insufficient MFA",async()=>{
    expect((await requestLoginEmailChange(owner," next@example.com ",true)).success).toBe(true);
    expect(mock.updateUser).toHaveBeenCalledWith({email:"next@example.com"},expect.objectContaining({emailRedirectTo:window.location.origin}));
    expect(mock.from).not.toHaveBeenCalled();expect(mock.updateLocal).not.toHaveBeenCalled();
    mock.updateUser.mockClear();
    mock.assurance.mockResolvedValue({data:{currentLevel:"aal1",nextLevel:"aal2"},error:null});
    expect((await requestLoginEmailChange(owner,"other@example.com",true)).success).toBe(false);
    expect(mock.updateUser).not.toHaveBeenCalled();
  });
  it("syncs a verified login email without restoring a cleared avatar or overwriting a chosen name", async () => {
    const profile = { ...owner, avatar_url: "" };
    const auth = { email: "new-login@example.com", user_metadata: { name: "Provider Name", picture: "https://example.com/avatar" } };
    const query = {
      eq: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: { email: auth.email }, error: null }),
    };
    const update = vi.fn().mockReturnValue(query);
    mock.from.mockReturnValue({ update });
    expect(await syncVerifiedAuthProfile(getSupabaseClient(), profile, auth)).toEqual({ ...profile, email: auth.email });
    expect(update).toHaveBeenCalledWith({ email: auth.email });
    expect(query.eq).toHaveBeenCalledWith("organization_id", owner.organization_id);
    expect(query.eq).toHaveBeenCalledWith("email", owner.email);
  });
  it("offers 24 distinct local avatars, excludes the current random choice, and crops within source bounds",()=>{
    expect(new Set(AVATARS).size).toBe(24);
    expect(randomAvatar(AVATARS[0],()=>0)).toBe(AVATARS[1]);
    expect(validAvatarChoice(AVATARS[0])).toBe(true);
    expect(validAvatarChoice("https://tracker.example/avatar")).toBe(false);
    expect(cropRectangle(1200,800,{zoom:1,x:50,y:50})).toEqual({sx:200,sy:0,size:800});
    const rect=cropRectangle(800,1200,{zoom:2,x:100,y:100});
    expect(rect.sx+rect.size).toBe(800);expect(rect.sy+rect.size).toBe(1200);
  });
  it("saves avatars and business details independently",async()=>{
    render(<ProfileSettingsSection/>);
    fireEvent.click(screen.getByRole("button",{name:"Choose avatar"}));
    fireEvent.click(screen.getByRole("button",{name:"Avatar 1",exact:true}));
    fireEvent.click(screen.getByRole("button",{name:"Save changes"}));
    await waitFor(()=>expect(mock.updateProfile).toHaveBeenCalledWith({full_name:"Owner",avatar_url:AVATARS[0]}));
    fireEvent.change(screen.getByLabelText("Business name"),{target:{value:"Updated Shop"}});
    fireEvent.click(screen.getByRole("button",{name:"Save business details"}));
    await waitFor(()=>expect(mock.saveBusinessProfile).toHaveBeenCalledWith(expect.objectContaining({name:"Updated Shop",email:org.email})));
    expect(screen.getByLabelText("Login email")).toHaveValue(owner.email);
  });
  it("keeps business fields read-only for staff",()=>{
    authUser={...owner,role:"MANAGER"};render(<ProfileSettingsSection/>);
    expect(screen.getByLabelText("Business name")).toBeDisabled();
    expect(screen.queryByRole("button",{name:"Save business details"})).toBeNull();
  });
  it("includes business identity on receipts and workbook without changing financial records",()=>{
    const transaction={id:"tx",type:"income",amount_paisa:10050,category_id:null,account_id:"cash",business_date:"2026-12-14",device_entry_time:"2026-12-14T10:00:00Z",status:"active",raw_text:"Printing",idempotency_key:"key",created_by:"owner",created_at:"",updated_at:""} as Transaction;
    const view=render(<BusinessIdentityContext.Provider value={org}><TransactionPrintReceipt transaction={transaction} typeLabel="Income" isVoided={false} receiptDescription="Printing"/></BusinessIdentityContext.Provider>);
    expect(view.container.querySelector("h1")?.textContent).toBe(org.name);
    expect(view.container.textContent).toContain(org.email);
    const book=buildReportsWorkbook({transactions:[transaction],categories:[],fromDate:"2026-12-14",toDate:"2026-12-14",type:"all",categoryId:"all",trend:[],grouping:"day",business:org});
    expect(book.sheets[0].title).toContain(org.name);expect(book.sheets[0].metadata).toContain(org.email);
    expect(book.sheets[0].rows.find(r=>r.values[0]==="Income")?.values[1]).toBe(100.5);
    expect(transaction.amount_paisa).toBe(10050);
  });
});

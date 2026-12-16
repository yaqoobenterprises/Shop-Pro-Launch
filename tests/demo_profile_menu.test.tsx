import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProfileMenu } from "../src/components/layout/ProfileMenu";
const state=vi.hoisted(()=>({demo:true, navigate:vi.fn(), exit:vi.fn()}));
vi.mock("../src/context/AuthContext",()=>({useAuth:()=>({isDemoMode:state.demo,user:{full_name:"Ali Ahmed",avatar_url:"/avatars/avatar-08.svg"},organization:{owner_name:"Ali Ahmed"},exitDemoMode:state.exit,signOut:vi.fn()})}));
vi.mock("../src/context/AppContext",()=>({useApp:()=>({setCurrentView:state.navigate})}));
vi.mock("../src/i18n",()=>({useI18n:()=>({t:(key:string)=>({"header.openAccountMenu":"Account menu","nav.settings":"Settings","header.exitDemoSandbox":"Exit demo","header.logout":"Sign out"}[key]||key)})}));
afterEach(()=>{cleanup();vi.clearAllMocks();state.demo=true;});
describe("Demo profile menu",()=>{
  it("hides settings but permits leaving demo",()=>{
    render(<ProfileMenu mobile/>);
    fireEvent.click(screen.getByRole("button",{name:"Account menu"}));
    expect(screen.queryByRole("button",{name:"Settings"})).toBeNull();
    expect(screen.getByRole("img",{name:"Ali Ahmed"})).toHaveAttribute("src","/avatars/avatar-08.svg");
    fireEvent.click(screen.getByRole("button",{name:"Exit demo"}));
    expect(state.exit).toHaveBeenCalledOnce();
  });
  it("retains real account settings",()=>{
    state.demo=false;render(<ProfileMenu mobile/>);
    fireEvent.click(screen.getByRole("button",{name:"Account menu"}));
    fireEvent.click(screen.getByRole("button",{name:"Settings"}));
    expect(state.navigate).toHaveBeenCalledWith("settings");
  });
});

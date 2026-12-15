import type { Organization, UserProfile } from "../types";
import { getSecurityPrincipal } from "../lib/security";
import { getSupabaseClient } from "../lib/supabase";
import { sqliteRepository } from "./sqliteRepository";
import { getErrorMessage } from "../lib/authErrors";

export type BusinessFields = {name:string;email:string;phone:string;address:string};
export function businessFields(org?: Partial<Organization>|null):BusinessFields {
  return {name:org?.name||"",email:org?.email||"",phone:org?.phone||"",address:org?.address||""};
}
export function validateBusiness(input:BusinessFields):BusinessFields {
  const fields=businessFields(input);
  for(const key of ["name","email","phone","address"] as const) fields[key]=fields[key].trim();
  if(!fields.name||fields.name.length>255)throw Error("Enter a business name of up to 255 characters.");
  if(fields.email&&(fields.email.length>255||!validEmail(fields.email)))throw Error("Enter a valid business email.");
  if(fields.phone&&(fields.phone.length>50||!/^\+?[\d ().-]{3,50}$/.test(fields.phone)||!/[0-9]{3}/.test(fields.phone.replace(/\D/g,""))))throw Error("Enter a valid phone number.");
  if(fields.address.length>1000)throw Error("Address must be at most 1,000 characters.");
  return fields;
}
export function validEmail(value:string){return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)&&value.length<=254;}
function assertScope(user:UserProfile,orgId:string,owner=false){
  const current=getSecurityPrincipal();
  if(!current||current.id!==user.id||current.organizationId!==orgId||user.organization_id!==orgId||!user.is_active||(owner&&(user.role!=="OWNER"||current.role!=="OWNER")))throw Error("You do not have permission to make this change.");
}
async function verifyCloudIdentity(user:UserProfile,orgId:string,owner=false){
  assertScope(user,orgId,owner);
  const client=getSupabaseClient();
  const {data,error}=await client.auth.getUser();
  if(error||data.user?.id!==user.id)throw Error("Sign in again to change your settings.");
  const assurance=await client.auth.mfa.getAuthenticatorAssuranceLevel();
  if(assurance.error||!assurance.data||!assurance.data.currentLevel||(assurance.data.nextLevel==="aal2"&&assurance.data.currentLevel!=="aal2"))throw Error("Complete your security verification first.");
  assertScope(user,orgId,owner);
  return {client,authUser:data.user};
}
export async function saveBusinessFields(user:UserProfile,orgId:string,cloud:boolean,input:BusinessFields){
  try{
    assertScope(user,orgId,true);
    let fields=validateBusiness(input);
    if(cloud){
      const {client}=await verifyCloudIdentity(user,orgId,true);
      const {data,error}=await client.from("organizations").update(fields).eq("id",orgId).select("id,name,email,phone,address").maybeSingle();
      if(error)throw error;
      if(!data||data.id!==orgId)throw Error("Business update was not authorized.");
      fields=businessFields(data);
      assertScope(user,orgId,true);
    }
    assertScope(user,orgId,true);
    try{await sqliteRepository.updateOrganization({id:orgId,...fields});}
    catch(e){if(!cloud)throw e;return {success:true as const,fields,warning:"Saved online. Local cache refresh is pending."};}
    return {success:true as const,fields};
  }catch(e){return {success:false as const,error:getErrorMessage(e,"Could not save business information.")};}
}
export async function requestLoginEmailChange(user:UserProfile,email:string,cloud:boolean){
  try{
    if(!cloud)throw Error("Email changes require an online account.");
    const next=email.trim().toLowerCase();
    if(!validEmail(next))throw Error("Enter a valid email address.");
    const {client,authUser}=await verifyCloudIdentity(user,user.organization_id);
    if(next===authUser.email?.toLowerCase())throw Error("Enter a different email address.");
    const {error}=await client.auth.updateUser({email:next},{emailRedirectTo:window.location.origin});
    if(error)throw error;
    return {success:true as const};
  }catch(e){return {success:false as const,error:getErrorMessage(e,"Could not request email change.")};}
}

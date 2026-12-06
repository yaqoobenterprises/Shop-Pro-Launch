import { getSupabaseClient } from '../lib/supabase';
import { getSecurityPrincipal, requireOrganization } from '../lib/security';
import { requireAuthoritativeCloudRead } from './ledgerReadPolicy';
import type { InventoryAction,InventoryPage,InventoryItem,InventoryHistory } from '../types/inventory';
export class InventoryRequestError extends Error {constructor(message:string,public definitive:boolean){super(message);this.name='InventoryRequestError';}}
async function rpc<T>(org:string,name:string,args:Record<string,unknown>):Promise<T>{
  const principal=requireOrganization(org);await requireAuthoritativeCloudRead(principal,'inventory');
  if(getSecurityPrincipal()?.id!==principal.id||getSecurityPrincipal()?.organizationId!==org)throw new InventoryRequestError('Account changed. Reopen Inventory.',false);
  const {data,error}=await getSupabaseClient().rpc(name,{p_org:org,...args});
  if(error)throw new InventoryRequestError(error.message,/^(P0001|22\w{3}|23\w{3}|42501)$/.test(error.code||''));
  if(getSecurityPrincipal()?.id!==principal.id||getSecurityPrincipal()?.organizationId!==org)throw new InventoryRequestError('Account changed while saving. Confirm the saved operation after signing back in.',false);
  return data as T;
}
export const inventoryService={
  list:(org:string,query:Record<string,unknown>)=>rpc<InventoryPage>(org,'inventory_read',{p_query:query}),
  history:(org:string,itemId:string,before?:string)=>rpc<InventoryHistory>(org,'inventory_read',{p_query:{itemId,...(before?{before}:{})}}),
  write:async(org:string,operation:string,action:InventoryAction,data:Record<string,unknown>)=>{
    const item=await rpc<InventoryItem>(org,'inventory_write',{p_operation:operation,p_action:action,p_data:data});
    if(!item?.id||typeof item.quantity!=='string'||!/^\d{1,9}(\.\d{1,3})?$/.test(item.quantity)||!Number.isSafeInteger(item.version))throw new InventoryRequestError('The save acknowledgement could not be verified. Retry the saved change.',false);
    return item;
  },
};

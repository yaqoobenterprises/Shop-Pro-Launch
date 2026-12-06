import { useRef,useState } from 'react';
import { getSecurityPrincipal } from '../lib/security';
import { inventoryService,InventoryRequestError } from '../services/inventoryService';
import type { InventoryAction,InventoryItem } from '../types/inventory';
interface Pending {operation:string;action:InventoryAction;data:Record<string,unknown>}
export function useInventoryCommand(org:string,onSaved:(item:InventoryItem)=>void){
  const key=`shop-pro:inventory-pending:${org}:${getSecurityPrincipal()?.id}`;
  const [pending,setPending]=useState<Pending|null>(()=>{try{return JSON.parse(localStorage.getItem(key)||'null');}catch{return null;}});
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const running=useRef(false);
  async function execute(request:Pending){
    if(running.current)return;running.current=true;
    setBusy(true);setError('');
    try{
      localStorage.setItem(key,JSON.stringify(request));setPending(request);
    }catch{setError('Browser storage is unavailable. Enable it before saving inventory.');setBusy(false);running.current=false;return;}
    try{
      const item=await inventoryService.write(org,request.operation,request.action,request.data);
      try{localStorage.removeItem(key);}catch{/* An exact replay remains safe. */}
      setPending(null);onSaved(item);
    }catch(failure){
      const accessBlocked=pending&&/access required|sign in|session|account changed|owner or manager/i.test(failure instanceof Error?failure.message:'');
      if(failure instanceof InventoryRequestError&&failure.definitive&&!accessBlocked){try{localStorage.removeItem(key);}catch{/* Retained operation may be retried safely. */}setPending(null);}
      setError(failure instanceof Error?failure.message:'The save could not be confirmed. Retry the same operation.');
    }finally{setBusy(false);running.current=false;}
  }
  return{pending,busy,error,clearError:()=>setError(''),run:(action:InventoryAction,data:Record<string,unknown>)=>{if(!busy&&!pending)return execute({operation:crypto.randomUUID(),action,data});},retry:()=>{if(pending&&!busy)return execute(pending);}};
}

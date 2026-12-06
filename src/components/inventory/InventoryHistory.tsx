import { useEffect,useState } from 'react';
import { inventoryService } from '../../services/inventoryService';
import { inventoryQuantity } from '../../lib/inventoryNumbers';
import { Button } from '../ui/button';
import type { InventoryMovement } from '../../types/inventory';
export function InventoryHistory({org,item}:{org:string;item:string}){
  const [rows,setRows]=useState<InventoryMovement[]>([]),[more,setMore]=useState(false),[busy,setBusy]=useState(true),[error,setError]=useState('');
  useEffect(()=>{let active=true;void inventoryService.history(org,item).then(page=>{if(active){setRows(page.rows);setMore(page.hasMore);}}).catch(failure=>{if(active)setError(failure.message);}).finally(()=>{if(active)setBusy(false);});return()=>{active=false;};},[org,item]);
  async function load(){setBusy(true);setError('');try{const page=await inventoryService.history(org,item,rows.at(-1)?.sequence);setRows(current=>[...current,...page.rows]);setMore(page.hasMore);}catch(failure){setError(failure instanceof Error?failure.message:'Could not load history.');}finally{setBusy(false);}}
  return <div className="space-y-4">{error&&<p role="alert">{error}</p>}<ul className="divide-y divide-border">{rows.map(row=><li key={row.sequence} className="flex justify-between gap-4 py-3 text-sm"><div><strong>{{OPENING:'Opening stock',IN:'Stock in',OUT:'Stock out',COUNT:'Stock count'}[row.kind]||row.kind}</strong><p>{row.note}</p><small className="text-muted-foreground">{new Date(row.at).toLocaleString('en-PK',{timeZone:'Asia/Karachi'})}</small></div><div className="text-right tabular-nums"><strong>{row.change.startsWith('-')?'':'+'}{inventoryQuantity(row.change)}</strong><p>Balance: {inventoryQuantity(row.balance)}</p></div></li>)}</ul>{busy&&<p role="status">Loading stock history…</p>}{!busy&&!rows.length&&!error&&<p>No stock movements yet.</p>}{more&&<Button variant="outline" disabled={busy} onClick={()=>void load()}>Load earlier movements</Button>}</div>;
}

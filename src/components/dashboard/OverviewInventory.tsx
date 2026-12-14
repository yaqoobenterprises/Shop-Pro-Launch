import { useEffect,useState,type ReactNode } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useApp } from '../../context/AppContext';
import { getSupabaseClient } from '../../lib/supabase';
import { getKarachiBusinessDate } from '../../lib/dates';
import { loadInventory } from '../../services/inventoryService';
import { readParties,type PartyPage } from '../../services/partyService';
import { OverviewValue } from './OverviewPanels';
type Position={receive:number;pay:number;low:string[];overdue:number;bestSeller?:string};
export function OverviewInventory({onOpen,children}:{onOpen:()=>void;children?:ReactNode}) {
 const {organization,isDemoMode}=useAuth();const {dataVersion,setCurrentView}=useApp();
 const [state,setState]=useState<Position>(),[error,setError]=useState(''),[retry,setRetry]=useState(0);
 useEffect(()=>{if(isDemoMode||!organization.id)return;let active=true;setState(undefined);setError('');void Promise.all([
  loadInventory(organization.id),
  readParties<{receivables:{amount:string};payables:{amount:string}}>(organization.id,{obligations:true}),
  readParties<PartyPage>(organization.id,{kind:'CUSTOMER',scope:'overdue'}),
  readParties<PartyPage>(organization.id,{kind:'SUPPLIER',scope:'overdue'}),
  getSupabaseClient().rpc('shop_best_seller',{target_shop:organization.id,start_date:`${getKarachiBusinessDate().slice(0,7)}-01`,end_date:getKarachiBusinessDate()}),
 ]).then(([catalog,due,customers,suppliers,best])=>{
  const values=[Number(due.receivables.amount),Number(due.payables.amount),Number(customers.summary.overdueMinor)+Number(suppliers.summary.overdueMinor)];
  if(values.some(value=>!Number.isSafeInteger(value)))throw new Error('Udhaar exceeds supported precision.');
  if(best.error)throw best.error;
  if(active)setState({bestSeller:best.data||undefined,receive:values[0],pay:values[1],overdue:values[2],low:catalog.items.filter(item=>item.kind==='stock'&&Number(item.quantity)<=Number(item.minimum_quantity||0)).map(item=>item.name)});
 }).catch(()=>{if(active)setError('Udhaar and stock unavailable.');});return()=>{active=false;};},[organization.id,isDemoMode,dataVersion,retry]);
 if(isDemoMode)return <>{children}</>;
 return <><section className="overview-panel" aria-label="Udhaar and stock"><div className="overview-panel-head"><h2>Udhaar &amp; stock</h2><button className="overview-link" onClick={()=>setCurrentView('parties')}>Udhaar</button></div>
 {error?<p role="alert">{error} <button onClick={()=>setRetry(v=>v+1)}>Retry</button></p>:<dl className="overview-inventory-grid"><div><dt>Udhaar to receive</dt><dd><OverviewValue amount={state?.receive}/></dd></div><div><dt>Udhaar to pay</dt><dd><OverviewValue amount={state?.pay}/></dd></div><div><dt>Low stock</dt><dd><button className="overview-link" onClick={onOpen}>{state?state.low.length:'—'}</button></dd></div></dl>}
 </section>{children}<section className="overview-panel" aria-label="Needs attention"><h2>Needs attention</h2>{state?.bestSeller&&<p>Best seller · {state.bestSeller}</p>}{error?<p>Attention data unavailable.</p>:!state?<p role="status">Loading…</p>:!state.low.length&&!state.overdue?<p>Nothing overdue.</p>:<ul>{state.overdue>0&&<li>Overdue udhaar · <OverviewValue amount={state.overdue}/></li>}{state.low.slice(0,3).map(name=><li key={name}>{name} · Low stock</li>)}</ul>}</section></>;
}

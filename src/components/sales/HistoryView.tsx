import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useApp } from '../../context/AppContext';
import { getSupabaseClient } from '../../lib/supabase';
import { canManageInventory } from '../../lib/permissions';
import { formatPaisa } from '../../lib/money';
import type { Transaction } from '../../types/ledger';
import { ledgerService } from '../../services/ledgerService';
import { loadInventory, type InventoryCatalog, type InventoryDocument } from '../../services/inventoryService';
import { WorkspacePageHeader } from '../layout/WorkspacePageHeader';
import { TransactionDetailModal } from '../common/TransactionDetailModal';
import { EditModal } from '../chat/EditModal';
import { VoidModal } from '../chat/VoidModal';
import { InventoryDetail } from '../inventory/InventoryDetail';
import { Select } from '../common/Select';
import { Button } from '../common/Button';
import { useLedgerRefresh } from '../../hooks/useLedgerRefresh';
import { TransactionsExplorerView } from './TransactionsExplorerView';
import '../inventory/inventory.css';
type HistoryRow={id:string;source:string;business_date:string;kind:string;label:string;amount_paisa:number;status:string;party_id:string|null};
export function HistoryView() {
 const {isDemoMode}=useAuth();
 return isDemoMode?<TransactionsExplorerView/>:<ShopHistory/>;
}
function ShopHistory() {
 const {organization,user}=useAuth();const canManage=canManageInventory(user?.role);const {refreshData,setCurrentView,startNewEntry}=useApp();
 const [rows,setRows]=useState<HistoryRow[]>(),[page,setPage]=useState(0),[filter,setFilter]=useState('all'),[search,setSearch]=useState('');
 const [from,setFrom]=useState(''),[to,setTo]=useState(''),[issue,setIssue]=useState(''),[revision,setRevision]=useState(0);
 const [catalog,setCatalog]=useState<InventoryCatalog>(),[inventory,setInventory]=useState<InventoryDocument>();
 const [cash,setCash]=useState<Transaction|null>(null),[editing,setEditing]=useState<Transaction|null>(null),[voiding,setVoiding]=useState<Transaction|null>(null);
 const [more,setMore]=useState(false);
 const changed=()=>{setRevision(v=>v+1);refreshData();};
 useLedgerRefresh(async()=>{setRevision(v=>v+1);});
 useEffect(()=>{let active=true;setIssue('');setRows(undefined);const timer=setTimeout(()=>{void(async()=>{
  const {data,error}=await getSupabaseClient().rpc('shop_history_read',{target_shop:organization.id,search_text:search.trim(),filter_kind:filter,from_date:from||null,to_date:to||null,page_number:page});
  if(error)throw new Error(error.message);if(active){setRows(data.slice(0,25));setMore(data.length>25);}
 })().catch(e=>{if(active)setIssue(e.message);});},150);return()=>{active=false;clearTimeout(timer);};},[organization.id,page,filter,search,from,to,revision]);
 const open=async(row:HistoryRow)=>{setIssue('');try{
  if(row.source==='cash'){
   const {data,error}=await getSupabaseClient().from('transactions').select('*').eq('organization_id',organization.id).eq('id',row.id).single();if(error)throw error;setCash(data as Transaction);
  }else if(row.source==='inventory'){
   const [items,doc]=await Promise.all([loadInventory(organization.id),getSupabaseClient().from('inventory_document_balances').select('*').eq('organization_id',organization.id).eq('id',row.id).single()]);if(doc.error)throw doc.error;setCatalog(items);setInventory(doc.data);
  }else {setCurrentView('parties');if(row.party_id)window.location.hash=`/udhaar/${row.party_id}`;}
 }catch(e){setIssue(e instanceof Error?e.message:'Entry unavailable.');}};
 return <div className="sp-workspace-page inventory-page"><WorkspacePageHeader view="sales" actions={<Button onClick={startNewEntry}>New sale</Button>}/>
 <h2>History</h2><div className="inventory-toolbar"><input type="search" aria-label="Search history" placeholder="Reference or description" value={search} onChange={e=>{setSearch(e.target.value);setPage(0);}}/><Select value={filter} aria-label="History filter" onChange={e=>{setFilter(e.target.value);setPage(0);}}>{[['all','All entries'],['sale','Sales'],['purchase','Purchases'],['expense','Expenses'],['payment','Payments'],['count','Stock'],['withdrawal','Withdrawals']].map(([id,label])=><option key={id} value={id}>{label}</option>)}</Select></div>
 <div className="inventory-fields"><label className="settings-field">From<input type="date" value={from} onChange={e=>{setFrom(e.target.value);setPage(0);}}/></label><label className="settings-field">To<input type="date" min={from} value={to} onChange={e=>{setTo(e.target.value);setPage(0);}}/></label></div>
 {issue&&<p role="alert">{issue} <Button onClick={()=>setRevision(v=>v+1)}>Retry</Button></p>}{!rows&&!issue?<div className="skeleton" role="status">Loading history…</div>:rows?.length?<ul className="inventory-list">{rows.map(row=><li key={`${row.source}:${row.id}`}><div><strong>{row.label}</strong><small>{row.business_date} · {row.kind}{row.status==='voided'?' · Reversed':''}</small></div><strong>{formatPaisa(row.amount_paisa)}</strong><Button variant="ghost" onClick={()=>void open(row)}>View</Button></li>)}</ul>:<p>No entries.</p>}
 {(page>0||more)&&<div className="inventory-actions"><Button variant="ghost" disabled={page===0} onClick={()=>setPage(v=>v-1)}>Previous</Button><Button variant="ghost" disabled={!more} onClick={()=>setPage(v=>v+1)}>Next</Button></div>}
 <TransactionDetailModal transaction={cash} isOpen={!!cash} onClose={()=>setCash(null)} canManage={canManage} onEdit={setEditing} onVoid={setVoiding} onRestore={async tx=>{try{await ledgerService.restoreTransaction(tx.id,tx.updated_at);setCash(null);changed();}catch(e){setIssue(e instanceof Error?e.message:'Restore failed.');}}}/>
 {editing&&<EditModal transaction={editing} onClose={()=>setEditing(null)} onConfirmEdit={async(id,updates,version)=>{await ledgerService.editTransaction(id,updates,version);changed();}}/>}
 {voiding&&<VoidModal transaction={voiding} onClose={()=>setVoiding(null)} onConfirmVoid={async(id,reason,version)=>{await ledgerService.voidTransaction(id,reason,version);setVoiding(null);changed();}}/>}
 {inventory&&catalog&&<InventoryDetail shop={organization.id} initialRecord={inventory} catalog={catalog} canWrite={canManage} onClose={()=>setInventory(undefined)} onChanged={changed}/>}
 </div>;
}

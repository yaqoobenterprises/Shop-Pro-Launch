import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useApp } from '../../context/AppContext';
import { canManageInventory } from '../../lib/permissions';
import { getKarachiBusinessDate } from '../../lib/dates';
import { formatPaisa } from '../../lib/money';
import { inventoryMoney } from '../../lib/inventoryAmounts';
import { loadInventory, type InventoryCatalog } from '../../services/inventoryService';
import { partyOperation, readParties, settlePartyDue, type Party, type PartyPage, type PartyStatement, type Cursor } from '../../services/partyService';
import { WorkspacePageHeader } from '../layout/WorkspacePageHeader';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';
import { InventoryPartyForm } from '../inventory/InventoryCatalogForms';
import { PaymentAccountSelect } from '../inventory/InventoryDocumentForm';
import { useInventoryPosting } from '../inventory/useInventoryPosting';
import '../inventory/inventory.css';
export function PartiesView() {
 const { organization, user, isDemoMode }=useAuth();
 if(!canManageInventory(user?.role)) return <p>Owner access required.</p>;
 if(isDemoMode) return <div className="sp-workspace-page"><WorkspacePageHeader view="parties"/><p>Sample udhaar is available in Stock demo.</p></div>;
 return <PartiesWorkspace key={organization.id} shop={organization.id}/>;
}
function PartiesWorkspace({shop}:{shop:string}) {
 const {refreshData,showToast}=useApp();
 const [kind,setKind]=useState<'CUSTOMER'|'SUPPLIER'>('CUSTOMER');
 const [archived,setArchived]=useState(false),[search,setSearch]=useState(''),[error,setError]=useState('');
 const [page,setPage]=useState<PartyPage>(),[after,setAfter]=useState<Cursor>(),[selected,setSelected]=useState<Party>();
 const [catalog,setCatalog]=useState<InventoryCatalog>(),[create,setCreate]=useState(false),[revision,setRevision]=useState(0);
 const changed=()=>{setRevision(v=>v+1);refreshData();};
 useEffect(()=>{let active=true;const inspect=()=>{const id=window.location.hash.split('/')[2];if(!id){setSelected(undefined);return;}void readParties<PartyStatement>(shop,{partyId:id}).then(data=>{if(active)setSelected(data.contact);}).catch(()=>{});};inspect();window.addEventListener('hashchange',inspect);return()=>{active=false;window.removeEventListener('hashchange',inspect);};},[shop]);
 useEffect(()=>{let active=true;void loadInventory(shop).then(rows=>{if(active)setCatalog(rows);}).catch(()=>{});return()=>{active=false;};},[shop,revision]);
 useEffect(()=>{let active=true;setError('');setPage(undefined);const timer=setTimeout(()=>{void readParties<PartyPage>(shop,{kind,state:archived?'archived':'active',search,after}).then(rows=>{if(active)setPage(rows);}).catch(e=>{if(active)setError(e.message);});},150);return()=>{active=false;clearTimeout(timer);};},[shop,kind,search,archived,after,revision]);
 return <div className="sp-workspace-page inventory-page"><WorkspacePageHeader view="parties" actions={<Button onClick={()=>setCreate(true)}>Add {kind==='CUSTOMER'?'customer':'supplier'}</Button>}/>
  <nav className="inventory-tabs" aria-label="Party type">{(['CUSTOMER','SUPPLIER'] as const).map(value=><button key={value} aria-current={value===kind?'page':undefined} onClick={()=>{setKind(value);setAfter(undefined);}}>{value==='CUSTOMER'?'Customers':'Suppliers'}</button>)}</nav>
  <div className="inventory-toolbar"><input aria-label="Search parties" type="search" placeholder="Name or phone" value={search} onChange={e=>{setSearch(e.target.value);setAfter(undefined);}}/><label><input type="checkbox" checked={archived} onChange={e=>{setArchived(e.target.checked);setAfter(undefined);}}/> Archived</label></div>
  {page&&<p role="status">Total due · {formatPaisa(Number(page.summary.dueMinor))} · Live</p>}
  {error?<p role="alert">{error} <Button variant="ghost" onClick={changed}>Retry</Button></p>:!page?<div className="skeleton" role="status">Loading udhaar…</div>:page.rows.length?<ul className="inventory-list">{page.rows.map(party=><li key={party.id}><div><strong>{party.name}</strong><small>{party.phone}</small></div><div><strong>{formatPaisa(Number(party.dueMinor))}</strong>{Number(party.overdueMinor)>0&&<small>Overdue · {formatPaisa(Number(party.overdueMinor))}</small>}</div><Button variant="ghost" onClick={()=>{setSelected(party);window.location.hash=`/udhaar/${party.id}`;}}>Statement</Button></li>)}</ul>:<p>No matching parties.</p>}
  {(after||page?.hasMore)&&<div className="inventory-actions"><Button variant="ghost" onClick={()=>setAfter(undefined)}>First page</Button><Button disabled={!page?.hasMore} onClick={()=>setAfter(page?.cursor)}>Next</Button></div>}
  {create&&<InventoryPartyForm shop={shop} kind={kind==='CUSTOMER'?'customer':'vendor'} onClose={()=>setCreate(false)} onSaved={()=>{setCreate(false);changed();showToast('success','Party saved');}}/>}
  {selected&&catalog&&<PartyStatementView key={selected.id} shop={shop} party={selected} catalog={catalog} onClose={()=>{setSelected(undefined);window.location.hash="/udhaar";}} onChanged={changed}/>}
 </div>;
}
function PartyStatementView({shop,party,catalog,onClose,onChanged}:{shop:string;party:Party;catalog:InventoryCatalog;onClose:()=>void;onChanged:()=>void}) {
 const {showToast}=useApp();
 const [statement,setStatement]=useState<PartyStatement>(),[revision,setRevision]=useState(0),[issue,setIssue]=useState('');
 const [amount,setAmount]=useState((Number(party.dueMinor)/100).toFixed(2));
 const [date,setDate]=useState(getKarachiBusinessDate());
 const [account,setAccount]=useState(catalog.accounts.find(row=>row.is_default)?.id||catalog.accounts[0]?.id||'');
 const [documentsAfter,setDocumentsAfter]=useState<Cursor>(),[paymentsAfter,setPaymentsAfter]=useState<Cursor>();
 const [reversing,setReversing]=useState<{id:string;action:'VOID_PAYMENT'|'VOID_DOCUMENT'}>();
 const [reason,setReason]=useState('');
 const reverse=useInventoryPosting(`party:${shop}:reverse:${party.id}`,(id,input:{id:string;action:'VOID_PAYMENT'|'VOID_DOCUMENT';reason:string})=>partyOperation(shop,id,input.action,{partyId:party.id,id:input.id,reason:input.reason}),()=>{setReversing(undefined);setReason('');setRevision(v=>v+1);onChanged();showToast('success',navigator.onLine?'Reversal saved':'Saved on device · Pending sync');});
 const [archivePending,setArchivePending]=useState(false);
 const {pending,busy,error,submit}=useInventoryPosting(`party:${shop}:payment:${party.id}`,(id,input:{party_id:string;amount:string;date:string;account_id:string})=>settlePartyDue(shop,id,input),()=>{setRevision(v=>v+1);onChanged();showToast('success',navigator.onLine?'Payment recorded':'Payment saved · Pending sync');});
 useEffect(()=>{let active=true;setIssue('');void readParties<PartyStatement>(shop,{partyId:party.id,documentsAfter,paymentsAfter}).then(data=>{if(active)setStatement(data);}).catch(e=>{if(active)setIssue(e.message);});return()=>{active=false;};},[shop,party.id,revision,documentsAfter,paymentsAfter]);
 const archive=async()=>{setArchivePending(true);try{await partyOperation(shop,crypto.randomUUID(),party.active?'ARCHIVE':'RESTORE',{id:party.id,version:statement?.contact.version||party.version});onChanged();onClose();}catch(e){setIssue(e instanceof Error?e.message:'Party update failed.');}finally{setArchivePending(false);}};
 const due=Number(statement?.contact.dueMinor??party.dueMinor);
 return <Modal isOpen isBusy={busy||reverse.busy||archivePending} onClose={onClose} title={party.name} maxWidth="3xl"><div className="inventory-form">
  <div className="inventory-totals"><span>Total due<strong>{formatPaisa(due)}</strong></span><span>Advance<strong>{formatPaisa(Number(statement?.contact.advanceMinor??party.advanceMinor))}</strong></span><span>Live</span></div>
  {issue&&<p role="alert">{issue}</p>}
  {party.active&&due>0&&<form className="inventory-form" onSubmit={e=>{e.preventDefault();if(pending){void submit();return;}const minor=inventoryMoney(amount);if(!minor||minor>due||!account){setIssue('Enter an amount within the total due and choose an account.');return;}void submit({party_id:party.id,amount:String(minor),date,account_id:account});}}>
   <h3>{party.kind==='CUSTOMER'?'Receive payment':'Pay supplier'}</h3><fieldset className="inventory-fields" disabled={busy||!!pending}>
    <label className="settings-field">Amount<input required inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)}/></label>
    <label className="settings-field">Account<PaymentAccountSelect catalog={catalog} value={account} onChange={setAccount}/></label>
    <label className="settings-field">Date<input required type="date" max={getKarachiBusinessDate()} value={date} onChange={e=>setDate(e.target.value)}/></label>
   </fieldset>{error&&<p role="alert">{error}</p>}<Button isLoading={busy} type="submit">{pending?'Retry payment':'Save payment'}</Button>
  </form>}
  {(reversing||reverse.pending)&&<form className="inventory-form" onSubmit={e=>{e.preventDefault();if(reverse.pending){void reverse.submit();return;}if(reversing&&reason.trim().length>=3)void reverse.submit({...reversing,reason:reason.trim()});}}><h3>Safe undo</h3><label className="settings-field">Reason<textarea required minLength={3} maxLength={500} value={reason} disabled={!!reverse.pending||reverse.busy} onChange={e=>setReason(e.target.value)}/></label>{reverse.error&&<p role="alert">{reverse.error}</p>}<Button type="submit" isLoading={reverse.busy}>{reverse.pending?'Retry undo':'Confirm undo'}</Button>{!reverse.pending&&<Button variant="ghost" type="button" onClick={()=>setReversing(undefined)}>Cancel</Button>}</form>}
  <h3>Documents</h3><ul className="inventory-history">{statement?.documents.map(doc=><li key={doc.id}><span>{doc.reference||doc.kind}<small>{doc.date}{doc.dueDate?` · Due ${doc.dueDate}`:''}{doc.voidedAt?' · Voided':''}</small></span><span>{formatPaisa(Number(doc.amountMinor))}<small>{Number(doc.remainingMinor)===0?'Paid':Number(doc.remainingMinor)===Number(doc.amountMinor)?'Unpaid':'Partial'} · Due {formatPaisa(Number(doc.remainingMinor))}</small>{!doc.stockLinked&&!doc.voidedAt&&<Button variant="ghost" disabled={busy||reverse.busy} onClick={()=>setReversing({id:doc.id,action:'VOID_DOCUMENT'})}>Undo entry</Button>}</span></li>)}</ul>
  {statement?.documentsMore&&<Button variant="ghost" onClick={()=>setDocumentsAfter(statement.documentsCursor)}>Older documents</Button>}
  <h3>Payments</h3><ul className="inventory-history">{statement?.payments.map(row=><li key={row.id}><span>{row.date} · {row.accountName}{row.voidedAt?' · Voided':''}</span><strong>{formatPaisa(Number(row.amountMinor))}</strong>{!row.voidedAt&&!row.stockDocumentId&&!row.opening&&<Button variant="ghost" disabled={busy||reverse.busy} onClick={()=>setReversing({id:row.id,action:'VOID_PAYMENT'})}>Undo payment</Button>}</li>)}</ul>
  {statement?.paymentsMore&&<Button variant="ghost" onClick={()=>setPaymentsAfter(statement.paymentsCursor)}>Older payments</Button>}
  <Button variant="ghost" disabled={archivePending} onClick={()=>void archive()}>{party.active?'Archive':'Restore'}</Button>
 </div></Modal>;
}

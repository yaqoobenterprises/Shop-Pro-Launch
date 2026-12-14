import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useApp } from '../../context/AppContext';
import { getKarachiBusinessDate } from '../../lib/dates';
import { inventoryMoney } from '../../lib/inventoryAmounts';
import { loadInventory, type InventoryCatalog } from '../../services/inventoryService';
import { recordBusinessBill } from '../../services/partyService';
import { useInventoryPosting } from '../inventory/useInventoryPosting';
import { InventoryPartyForm } from '../inventory/InventoryCatalogForms';
import { PaymentAccountSelect } from '../inventory/InventoryDocumentForm';
import { Select } from '../common/Select';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
export function BusinessBillForm({onClose}:{onClose:()=>void}) {
 const {organization}=useAuth(); const {refreshData,showToast}=useApp(); const shop=organization.id;
 const [catalog,setCatalog]=useState<InventoryCatalog>(),[revision,setRevision]=useState(0),[create,setCreate]=useState(false);
 const [paymentState,setPaymentState]=useState<'paid'|'unpaid'|'part'>('unpaid');
 const [party,setParty]=useState(''),[amount,setAmount]=useState(''),[paid,setPaid]=useState('0'),[account,setAccount]=useState('');
 const [date,setDate]=useState(getKarachiBusinessDate()),[due,setDue]=useState(''),[note,setNote]=useState(''),[issue,setIssue]=useState('');
 const {pending,busy,error,submit}=useInventoryPosting<Record<string,unknown>>(`bill:${shop}`, (id,payload)=>recordBusinessBill(shop,id,payload),()=>{refreshData();showToast('success',navigator.onLine?'Expense saved':'Saved on device · Pending sync');onClose();});
 useEffect(()=>{let active=true;void loadInventory(shop).then(rows=>{if(active){setCatalog(rows);setAccount(current=>current||rows.accounts.find(a=>a.type==='CASH')?.id||rows.accounts[0]?.id||'');}}).catch(e=>{if(active)setIssue(e.message);});return()=>{active=false;};},[shop,revision]);
 return <Modal isOpen isBusy={busy} onClose={onClose} title="Expense bill"><form className="inventory-form" onSubmit={e=>{e.preventDefault();if(pending){void submit();return;}const total=inventoryMoney(amount),now=inventoryMoney(paid);if(!total||now===null||now>total||(paymentState==='part'&&(!now||now>=total))||!party||(now>0&&!account)){setIssue('Check amount, paid amount and supplier.');return;}void submit({party_id:party,amount:String(total),paid:String(now),date,due_date:now<total?due||null:null,account_id:now?account:null,reference:note||'Expense',note});}}>
  <fieldset className="inventory-form" disabled={busy||!!pending}><label className="settings-field">Amount<input required inputMode="decimal" value={amount} onChange={e=>{setAmount(e.target.value);if(paymentState==="paid")setPaid(e.target.value);}}/></label>
  <label className="settings-field">Status<select value={paymentState} onChange={e=>{const state=e.target.value as typeof paymentState;setPaymentState(state);if(state==='unpaid')setPaid('0');if(state==='paid')setPaid(amount);}}><option value="paid">Paid</option><option value="unpaid">Unpaid</option><option value="part">Partial</option></select></label>
  {paymentState==='part'&&<label className="settings-field">Paid now<input required inputMode="decimal" value={paid} onChange={e=>setPaid(e.target.value)}/></label>}
  <label className="settings-field">Supplier<Select searchable value={party} onChange={e=>setParty(e.target.value)}><option value="">Choose payee</option>{catalog?.parties.filter(p=>p.kind==='vendor').map(p=><option value={p.id} key={p.id}>{p.name}</option>)}</Select></label>
  <button className="inventory-text-button" type="button" onClick={()=>setCreate(true)}>Add payee</button>
  {catalog&&Number(paid)>0&&<label className="settings-field">Account<PaymentAccountSelect catalog={catalog} value={account} onChange={setAccount}/></label>}
  <div className="inventory-fields"><label className="settings-field">Date<input required type="date" max={getKarachiBusinessDate()} value={date} onChange={e=>setDate(e.target.value)}/></label><label className="settings-field">Due date<input type="date" min={date} value={due} onChange={e=>setDue(e.target.value)}/></label></div>
  <label className="settings-field">Description<input required maxLength={100} value={note} onChange={e=>setNote(e.target.value)}/></label></fieldset>
  {(issue||error)&&<p role="alert">{error||issue}</p>}<Button type="submit" isLoading={busy}>{pending?'Retry bill':'Save expense'}</Button>
 </form>{create&&<InventoryPartyForm shop={shop} kind="vendor" onClose={()=>setCreate(false)} onSaved={id=>{setCreate(false);setParty(id);setRevision(v=>v+1);}}/>}</Modal>;
}

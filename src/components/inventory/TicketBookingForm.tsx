import { useState } from 'react';
import { getKarachiBusinessDate } from '../../lib/dates';
import { inventoryMoney } from '../../lib/inventoryAmounts';
import type { InventoryCatalog } from '../../services/inventoryService';
import { recordTicket } from '../../services/partyService';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';
import { Select } from '../common/Select';
import { PaymentAccountSelect } from './InventoryDocumentForm';
import { useInventoryPosting } from './useInventoryPosting';
export function TicketBookingForm({shop,catalog,onClose,onPosted}:{shop:string;catalog:InventoryCatalog;onClose:()=>void;onPosted:()=>void}) {
 const [ticket,setTicket]=useState(''),[fee,setFee]=useState(''),[received,setReceived]=useState('');
 const [supplier,setSupplier]=useState(''),[customer,setCustomer]=useState(''),[date,setDate]=useState(getKarachiBusinessDate()),[due,setDue]=useState('');
 const [account,setAccount]=useState(catalog.accounts.find(a=>a.type==='CASH')?.id||catalog.accounts[0]?.id||''),[issue,setIssue]=useState('');
 const {pending,busy,error,submit}=useInventoryPosting<Record<string,unknown>>(`ticket:${shop}`,(id,payload)=>recordTicket(shop,id,payload),onPosted);
 const total=(inventoryMoney(ticket)||0)+(inventoryMoney(fee)||0);
 return <Modal isOpen isBusy={busy} onClose={onClose} title="Ticket booking"><form className="inventory-form" onSubmit={e=>{e.preventDefault();if(pending){void submit();return;}const price=inventoryMoney(ticket),service=inventoryMoney(fee),paid=inventoryMoney(received);if(!price||!service||paid===null||paid>total||!supplier||(paid<total&&!customer)||(paid>0&&!account)){setIssue('Check ticket price, fee, received and parties.');return;}void submit({ticket:String(price),fee:String(service),received:paid,supplier_id:supplier,customer_id:customer||null,date,due_date:paid<total?due||null:null,account_id:paid?account:null,reference:'Ticket booking'});}}>
 <fieldset className="inventory-form" disabled={busy||!!pending}><div className="inventory-fields">
  <label className="settings-field">Ticket price<input required inputMode="decimal" value={ticket} onChange={e=>setTicket(e.target.value)}/></label><label className="settings-field">Service fee<input required inputMode="decimal" value={fee} onChange={e=>setFee(e.target.value)}/></label><label className="settings-field">Received<input required inputMode="decimal" value={received} onChange={e=>setReceived(e.target.value)}/></label>
 </div><label className="settings-field">Supplier<Select searchable value={supplier} onChange={e=>setSupplier(e.target.value)}><option value="">Choose supplier</option>{catalog.parties.filter(p=>p.kind==='vendor').map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</Select></label>
 <label className="settings-field">Customer<Select searchable value={customer} onChange={e=>setCustomer(e.target.value)}><option value="">Choose customer</option>{catalog.parties.filter(p=>p.kind==='customer').map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</Select></label>
 <label className="settings-field">Account<PaymentAccountSelect catalog={catalog} value={account} onChange={setAccount}/></label>
 <div className="inventory-fields"><label className="settings-field">Date<input required type="date" max={getKarachiBusinessDate()} value={date} onChange={e=>setDate(e.target.value)}/></label>{(inventoryMoney(received)||0)<total&&<label className="settings-field">Due date<input type="date" min={date} value={due} onChange={e=>setDue(e.target.value)}/></label>}</div>
 </fieldset>{(issue||error)&&<p role="alert">{error||issue}</p>}<Button isLoading={busy} type="submit">{pending?'Retry booking':'Save booking'}</Button></form></Modal>;
}

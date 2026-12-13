import { PGlite } from '@electric-sql/pglite';
import { schema,ids,databaseVersion } from 'virtual:preview-bootstrap';
import { setSecurityPrincipal } from '../src/lib/security';
import { setupDemoWorkspace,DEMO_ORGANIZATION_ID,DEMO_USER_ID,DEMO_PROFILE,DEMO_ACCOUNTS } from '../src/services/demoModeService';
import { replaceCachedAccounts,getCachedAccounts } from '../src/services/offlineAccountStore';
let database,bootPromise,queue=Promise.resolve();
const org=crypto.randomUUID();
const accountIds=['55555555-5555-5555-5555-555555555555','66666666-6666-6666-6666-666666666666','77777777-7777-7777-7777-777777777777'];
async function call(name,args){
  if(!['inventory_read','inventory_write','party_read','party_write','party_stock_write'].includes(name))throw new Error('Only sample inventory and party records can use this database.');
  const values=Object.entries(args);if(values.some(([key])=>!/^p_[a-z_]+$/.test(key)))throw new Error('Invalid sample request.');
  return(await database.query(`SELECT public.${name}(${values.map(([key],i)=>`${key} := $${i+1}`).join(',')}) AS result`,values.map(([,value])=>value&&typeof value==='object'?JSON.stringify(value):value))).rows[0].result;
}
async function boot(){
  const [pgliteWasmModule,initdbWasmModule,fsBundle]=await Promise.all([WebAssembly.compileStreaming(fetch(`/db/${databaseVersion}/pglite.wasm`)),WebAssembly.compileStreaming(fetch(`/db/${databaseVersion}/initdb.wasm`)),fetch(`/db/${databaseVersion}/pglite.data`).then(response=>response.blob())]);
  database=await PGlite.create({pgliteWasmModule,initdbWasmModule,fsBundle});await database.exec(schema.replaceAll(ids.SHOP,org));
  const migrations=import.meta.glob(['../supabase/migrations/*_standard_inventory.sql','../supabase/migrations/*_party_credit_*.sql','../supabase/migrations/*_linked_stock_documents.sql'],{query:'?raw',import:'default',eager:true});for(const [,sql] of Object.entries(migrations).sort(([a],[b])=>a.localeCompare(b)))await database.exec(sql);
  for(const [index,account] of DEMO_ACCOUNTS.entries()){
    await database.query('INSERT INTO payment_accounts(id,organization_id,name,balance_paisa,current_balance,is_default) VALUES($1,$2,$3,$4,$5,$6)',[accountIds[index],org,account.name,account.balance_paisa,account.current_balance,account.is_default]);
    await database.query("INSERT INTO account_ledger_entries(organization_id,account_id,entry_type,amount_paisa,balance_after_paisa,business_date) VALUES($1,$2,'OPENING_BALANCE',$3,$3,'2026-12-01')",[org,accountIds[index],account.balance_paisa]);
  }
  await database.query("SELECT set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:ids.OWNER,session_id:ids.SESSION,aal:'aal2'})]);await database.exec('SET ROLE authenticated');
  for(const item of [{name:'A4 paper',sku:'A4-80',category:'PAPER',unit:'sheet',quantity:'1000',minimum:'100',costMinor:'100',priceMinor:'200'},{name:'Stamp paper 500',sku:'STAMP-500',category:'STAMP_PAPER',unit:'sheet',quantity:'10',minimum:'3',costMinor:'50000',priceMinor:'60000'},{name:'Blue pen',sku:'PEN-BLUE',category:'STATIONERY',unit:'piece',quantity:'8',minimum:'10',costMinor:'2000',priceMinor:'3000'}])await call('inventory_write',{p_org:org,p_operation:crypto.randomUUID(),p_action:'CREATE',p_data:item});
  const write=(action,data)=>call('party_write',{p_org:org,p_operation:crypto.randomUUID(),p_action:action,p_data:data});
  const customer=await write('CREATE',{kind:'CUSTOMER',name:'Ali Traders',phone:'0300 1234567',openingMinor:'680000',openingDirection:'DUE',date:'2026-12-01'});
  await write('DOCUMENT',{partyId:customer.id,amountMinor:'100000',paidMinor:'40000',accountId:accountIds[0],date:'2026-12-02',dueDate:'2026-12-05',reference:'PRINT-014',note:'Printing order'});
  await write('CREATE',{kind:'CUSTOMER',name:'School Office',openingMinor:'250000',openingDirection:'ADVANCE',date:'2026-12-01'});
  const supplier=await write('CREATE',{kind:'SUPPLIER',name:'Paper Supplier',phone:'0321 7654321',openingMinor:'1800000',openingDirection:'DUE',date:'2026-12-01'});
  const statement=await call('party_read',{p_org:org,p_query:{partyId:supplier.id}});
  await write('PAYMENT',{partyId:supplier.id,documentId:statement.documents[0].id,amountMinor:'300000',accountId:accountIds[1],date:'2026-12-03',reference:'Bank payment'});
  await setupDemoWorkspace();setSecurityPrincipal({...DEMO_PROFILE,full_name:'Sample owner'});await syncPartyBalances();
  for(const area of ['inventory','party'])localStorage.removeItem(`shop-pro:${area}-pending:${DEMO_ORGANIZATION_ID}:${DEMO_USER_ID}`);
}
async function syncPartyBalances(){
  const accounts=await call('party_read',{p_org:org,p_query:{accounts:true}}),cached=await getCachedAccounts(DEMO_ORGANIZATION_ID);
  await replaceCachedAccounts(DEMO_ORGANIZATION_ID,cached.map(account=>{const index=DEMO_ACCOUNTS.findIndex(sample=>sample.id===account.id),record=accounts.find(row=>row.id===accountIds[index]);return record?{...account,balance_paisa:Number(record.balanceMinor),current_balance:Number(record.balanceMinor)/100}:account;}));
}
export const startPreview=()=>bootPromise||=boot();
export async function rpc(name,args){await startPreview();if(args.p_org!==DEMO_ORGANIZATION_ID)return{data:null,error:{message:'Sample shop only',code:'42501'}};const result=queue.then(async()=>{const data=await call(name,{...args,p_org:org});if(name==='party_write'||name==='party_stock_write')await syncPartyBalances();return data;});queue=result.catch(()=>{});try{return{data:await result,error:null};}catch(error){return{data:null,error:{message:error.message,code:error.code||'XX000'}};}}

import { PGlite } from '@electric-sql/pglite';
import { schema, ids, databaseVersion } from 'virtual:preview-bootstrap';
import { setSecurityPrincipal } from '../src/lib/security';
import { shopToday } from '../src/lib/financeMoney';

export const session = { org: crypto.randomUUID(), user: ids.OWNER, name:'Preview owner' };
let database, bootPromise, queue = Promise.resolve();
const allowed = new Set(['finance_workspace','finance_initialize','finance_save_record','finance_report','finance_statement','finance_cancel_operation','finance_post_trade','finance_post_payment','finance_post_control','finance_post_return','finance_reverse','finance_period_control','finance_refund_booking','finance_adjust_balance']);
async function sqlRpc(name,args) {
  if (!allowed.has(name)) throw new Error('This action is unavailable in the sample preview.');
  const keys=Object.keys(args); if (keys.some(key=>!/^p_[a-z_]+$/.test(key))) throw new Error('Unsupported sample request.');
  const values=keys.map(key=>args[key] && typeof args[key]==='object' ? JSON.stringify(args[key]) : args[key]);
  return (await database.query(`SELECT public.${name}(${keys.map((key,index)=>`${key} := $${index+1}`).join(',')}) AS result`,values)).rows[0].result;
}
async function boot() {
  const [pgliteWasmModule,initdbWasmModule,fsBundle]=await Promise.all([
    WebAssembly.compileStreaming(fetch(`/db/${databaseVersion}/pglite.wasm`)),
    WebAssembly.compileStreaming(fetch(`/db/${databaseVersion}/initdb.wasm`)),
    fetch(`/db/${databaseVersion}/pglite.data`).then(r=>r.blob()),
  ]);
  database=await PGlite.create({pgliteWasmModule,initdbWasmModule,fsBundle});
  await database.exec(schema.replaceAll(ids.FINANCE_SHOP,session.org));
  const migrations=import.meta.glob('../supabase/migrations/20261205*_finance_*.sql',{query:'?raw',import:'default',eager:true});
  for(const [,sql] of Object.entries(migrations).sort(([a],[b])=>a.localeCompare(b))) await database.exec(sql);
  await database.query("SELECT set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:ids.OWNER,session_id:ids.SESSION,aal:'aal2'})]);
  await database.exec('SET ROLE authenticated');
  const org={p_org:session.org},today=shopToday();
  await sqlRpc('finance_initialize',{...org,p_cutover:today,p_fiscal_month:7});
  const record=(kind,data)=>sqlRpc('finance_save_record',{...org,p_kind:kind,p_id:null,p_version:null,p_data:data});
  const customer=await record('PARTY',{name:'Sample customer',customer:true});
  const supplier=await record('PARTY',{name:'Sample paper supplier',supplier:true});
  await record('PARTY',{name:'Sample ticket provider',supplier:true});
  const lender=await record('PARTY',{name:'Sample lender',supplier:true});
  const paper=await record('ITEM',{name:'A4 paper',kind:'PAPER',unit:'sheet',priceMinor:'1500',lowStock:'10'});
  const stamp=await record('ITEM',{name:'Stamp paper 500',kind:'GOODS',unit:'sheet',priceMinor:'60000',lowStock:'3'});
  for(const [name,price] of [['Black and white copy','500'],['Color printing','3000'],['Scanning','5000'],['Lamination','10000'],['Typing','20000'],['Agreement preparation','50000']]) await record('ITEM',{name,kind:'SERVICE',unit:'piece',priceMinor:price});
  const accounts=(await sqlRpc('finance_workspace',{...org,p_section:'ACCOUNTS',p_query:{}})).rows;
  const account=code=>accounts.find(a=>a.code===code).id;
  await sqlRpc('finance_post_control',{...org,p_operation:crypto.randomUUID(),p_kind:'OPENING',p_payload:{businessDate:today,verified:true,legacyReviewed:true,
    journal:[{accountId:account('1000'),amountMinor:'1000000'},{accountId:account('1010'),amountMinor:'2000000'},{accountId:account('1100'),partyId:customer.id,amountMinor:'100000'},{accountId:account('2000'),partyId:supplier.id,amountMinor:'-200000'},{accountId:account('2200'),partyId:lender.id,amountMinor:'-1000000'},{accountId:account('3000'),amountMinor:'-5500000'}],
    stock:[{itemId:paper.id,quantity:'100',valueMinor:'100000'},{itemId:stamp.id,quantity:'10',valueMinor:'500000'}],assets:[{name:'Sample printer',acquisitionDate:today,costMinor:'3000000',depreciationMinor:'0'}]}});
  await record('JOB',{title:'Sample rent agreement',partyId:customer.id});
  setSecurityPrincipal({id:session.user,organizationId:session.org,role:'OWNER',fullName:session.name});
}
export function startPreview() { return bootPromise ||= boot(); }
export async function rpc(name,args) {
  await startPreview();
  const operation=queue.then(()=>sqlRpc(name,args)); queue=operation.catch(()=>{});
  try {return {data:await operation,error:null};} catch(error){return {data:null,error:{message:error.message,code:error.code||'P0001'}};}
}

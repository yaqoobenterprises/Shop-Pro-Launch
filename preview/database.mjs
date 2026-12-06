import { PGlite } from '@electric-sql/pglite';
import { schema,ids,databaseVersion } from 'virtual:preview-bootstrap';
import { setSecurityPrincipal } from '../src/lib/security';
import { setupDemoWorkspace,DEMO_ORGANIZATION_ID,DEMO_USER_ID,DEMO_PROFILE } from '../src/services/demoModeService';
let database,bootPromise,queue=Promise.resolve();
const org=crypto.randomUUID();
async function call(name,args){
  if(!['inventory_read','inventory_write'].includes(name))throw new Error('Only sample inventory can use this database.');
  const values=Object.entries(args);if(values.some(([key])=>!/^p_[a-z_]+$/.test(key)))throw new Error('Invalid sample request.');
  return(await database.query(`SELECT public.${name}(${values.map(([key],i)=>`${key} := $${i+1}`).join(',')}) AS result`,values.map(([,value])=>value&&typeof value==='object'?JSON.stringify(value):value))).rows[0].result;
}
async function boot(){
  const [pgliteWasmModule,initdbWasmModule,fsBundle]=await Promise.all([WebAssembly.compileStreaming(fetch(`/db/${databaseVersion}/pglite.wasm`)),WebAssembly.compileStreaming(fetch(`/db/${databaseVersion}/initdb.wasm`)),fetch(`/db/${databaseVersion}/pglite.data`).then(response=>response.blob())]);
  database=await PGlite.create({pgliteWasmModule,initdbWasmModule,fsBundle});await database.exec(schema.replaceAll(ids.SHOP,org));
  const migrations=import.meta.glob('../supabase/migrations/*_standard_inventory.sql',{query:'?raw',import:'default',eager:true});for(const [,sql] of Object.entries(migrations).sort(([a],[b])=>a.localeCompare(b)))await database.exec(sql);
  await database.query("SELECT set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:ids.OWNER,session_id:ids.SESSION,aal:'aal2'})]);await database.exec('SET ROLE authenticated');
  for(const item of [{name:'A4 paper',sku:'A4-80',category:'PAPER',unit:'sheet',quantity:'1000',minimum:'100',costMinor:'100',priceMinor:'200'},{name:'Stamp paper 500',sku:'STAMP-500',category:'STAMP_PAPER',unit:'sheet',quantity:'10',minimum:'3',costMinor:'50000',priceMinor:'60000'},{name:'Blue pen',sku:'PEN-BLUE',category:'STATIONERY',unit:'piece',quantity:'8',minimum:'10',costMinor:'2000',priceMinor:'3000'}])await call('inventory_write',{p_org:org,p_operation:crypto.randomUUID(),p_action:'CREATE',p_data:item});
  await setupDemoWorkspace();setSecurityPrincipal({...DEMO_PROFILE,full_name:'Sample owner'});localStorage.removeItem(`shop-pro:inventory-pending:${DEMO_ORGANIZATION_ID}:${DEMO_USER_ID}`);
}
export const startPreview=()=>bootPromise||=boot();
export async function rpc(name,args){await startPreview();if(args.p_org!==DEMO_ORGANIZATION_ID)return{data:null,error:{message:'Sample shop only',code:'42501'}};const result=queue.then(()=>call(name,{...args,p_org:org}));queue=result.catch(()=>{});try{return{data:await result,error:null};}catch(error){return{data:null,error:{message:error.message,code:error.code||'P0001'}};}}

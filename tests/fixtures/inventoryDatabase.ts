import { PGlite } from '@electric-sql/pglite';
import { readFileSync,readdirSync } from 'node:fs';
export const SHOP='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',OTHER='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',OWNER='11111111-1111-1111-1111-111111111111',CASHIER='22222222-2222-2222-2222-222222222222',OUTSIDER='33333333-3333-3333-3333-333333333333',SESSION='44444444-4444-4444-4444-444444444444';
export const itemData={name:'A4 paper',sku:'A4',category:'PAPER',unit:'sheet',quantity:'100',minimum:'10',costMinor:'100',priceMinor:'200',notes:''};
export async function inventoryDatabase(){
  const db=await PGlite.create();await db.exec(readFileSync(new URL('./inventory_bootstrap.sql',import.meta.url),'utf8'));
  const directory=new URL('../../supabase/migrations/',import.meta.url);
  for(const name of readdirSync(directory).filter(name=>name.endsWith('_standard_inventory.sql')).sort())await db.exec(readFileSync(new URL(name,directory),'utf8'));
  async function identity(user=OWNER,aal='aal2'){await db.exec('RESET ROLE');await db.query("SELECT set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:user,session_id:SESSION,aal})]);await db.exec('SET ROLE authenticated');}
  async function rpc(name:string,args:unknown[]){return (await db.query<{result:any}>(`SELECT public.${name}(${args.map((_,i)=>`$${i+1}`).join(',')}) AS result`,args)).rows[0].result;}
  async function admin(sql:string,args:unknown[]=[]){await db.exec('RESET ROLE');try{return(await db.query<any>(sql,args)).rows;}finally{await db.exec('SET ROLE authenticated');}}
  await identity();return{db,identity,rpc,admin,write:(action:string,data:unknown,operation=crypto.randomUUID(),org=SHOP)=>rpc('inventory_write',[org,operation,action,JSON.stringify(data)]),read:(query:unknown={},org=SHOP)=>rpc('inventory_read',[org,JSON.stringify(query)]),close:()=>db.close()};
}

// @vitest-environment node
import { afterEach,beforeEach,expect,it } from 'vitest';
import { inventoryDatabase,itemData,SHOP,CASHIER,OUTSIDER,OWNER } from './fixtures/inventoryDatabase';
let f:Awaited<ReturnType<typeof inventoryDatabase>>;
beforeEach(async()=>{f=await inventoryDatabase();});afterEach(async()=>{await f?.close();});
it('tracks stock and immutable history with exact repeat-operation receipts',async()=>{
  const item=await f.write('CREATE',itemData),op=crypto.randomUUID();
  const data={id:item.id,quantity:'25',note:'New ream'};
  const received=await f.write('IN',data,op);expect(received.quantity).toBe('125.000');
  expect(await f.write('IN',data,op)).toEqual(received);
  await expect(f.write('IN',{...data,quantity:'26'},op)).rejects.toThrow(/different details/);
  await f.write('OUT',{id:item.id,quantity:'15',note:'Printing paper used'});
  const page=await f.read();expect(page.rows[0].quantity).toBe('110.000');expect(page.summary.valueMinor).toBe('11000');
  const history=await f.read({itemId:item.id});expect(history.rows.map((row:any)=>row.kind)).toEqual(['OUT','IN','OPENING']);
});
it('rejects negative stock, malformed inputs and stale counts without partial movements',async()=>{
  const item=await f.write('CREATE',itemData);
  await expect(f.write('OUT',{id:item.id,quantity:'101',note:'Sold'})).rejects.toThrow(/Not enough stock/);
  await expect(f.write('IN',{id:item.id,quantity:'1e2',note:'Bad input'})).rejects.toThrow(/valid/);
  await f.write('IN',{id:item.id,quantity:'1',note:'Delivery'});
  await expect(f.write('COUNT',{id:item.id,version:item.version,quantity:'90',note:'Counted'})).rejects.toThrow(/changed/);
  const latest=(await f.read()).rows[0];await f.write('COUNT',{id:item.id,version:latest.version,quantity:'99.5',note:'Physical count'});
  expect((await f.read()).rows[0].quantity).toBe('99.500');expect((await f.read({itemId:item.id})).rows).toHaveLength(3);
});
it('enforces role, tenant, session, MFA and cost visibility boundaries',async()=>{
  const item=await f.write('CREATE',itemData);
  await f.identity(CASHIER);expect((await f.read()).rows[0].costMinor).toBeNull();expect((await f.read()).summary.valueMinor).toBeNull();
  await expect(f.write('OUT',{id:item.id,quantity:'1',note:'No access'})).rejects.toThrow(/owner or manager/);
  await expect(f.db.query('SELECT * FROM public.inventory_items')).rejects.toThrow(/permission denied/);
  await f.identity(OUTSIDER);await expect(f.read()).rejects.toThrow(/shop access/);
  await f.identity(OWNER,'aal1');await expect(f.read()).rejects.toThrow(/shop access/);
  await f.identity();await f.admin('DELETE FROM auth.sessions WHERE user_id=$1',[OWNER]);await expect(f.read()).rejects.toThrow(/shop access/);
});
it('keeps SKU identity, stock units and archive rules consistent',async()=>{
  const item=await f.write('CREATE',itemData);
  await expect(f.write('CREATE',{...itemData,sku:' a4 '})).rejects.toThrow(/duplicate key/);
  await expect(f.write('EDIT',{...itemData,id:item.id,version:item.version,unit:'ream'})).rejects.toThrow(/unit cannot change/);
  await expect(f.write('ARCHIVE',{id:item.id,version:item.version})).rejects.toThrow(/zero/);
  const emptied=await f.write('OUT',{id:item.id,quantity:'100',note:'Supplies used'});
  await f.write('ARCHIVE',{id:item.id,version:emptied.version});expect((await f.read()).rows).toHaveLength(0);
  const archived=(await f.read({state:'archived'})).rows[0];await f.write('RESTORE',{id:archived.id,version:archived.version});expect((await f.read()).rows).toHaveLength(1);
});
it('paginates names and history without losing rows or filtering the summary totals',async()=>{
  await f.admin("INSERT INTO public.inventory_items(organization_id,name,category,unit) SELECT $1,'Item '||lpad(n::TEXT,3,'0'),'OTHER','piece' FROM generate_series(1,102) n",[SHOP]);
  const first=await f.read();expect(first.rows).toHaveLength(100);expect(first.hasMore).toBe(true);
  const second=await f.read({after:first.cursor});expect(second.rows).toHaveLength(2);expect(second.hasMore).toBe(false);
  expect(new Set([...first.rows,...second.rows].map(row=>row.id)).size).toBe(102);
  const filtered=await f.read({search:'Item 102'});expect(filtered.rows).toHaveLength(1);expect(filtered.summary.items).toBe('102');
});

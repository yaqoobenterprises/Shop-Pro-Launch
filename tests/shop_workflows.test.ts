import {BACKUP_TABLES} from '../scripts/backup_format';
import { profitEventsToRecords,calculateReportTotals } from '../src/lib/reportAnalytics';
// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const migrations = new URL('../supabase/migrations/', import.meta.url);
const db = new PGlite({ extensions: { uuid_ossp } });
const owner = randomUUID();
const otherOwner = randomUUID();
const cashier = randomUUID();
const paper = randomUUID();
const printing = randomUUID();
const customer = randomUUID();
const vendor = randomUUID();
const sale = randomUUID();
const day = '2026-01-10';
let shop: string;
let otherShop: string;
let account: string;

async function identity(user: string, aal = 'aal1') {
  await db.exec('SET ROLE authenticated');
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claim.aal', $2, false)", [user, aal]);
}
const item = (id: string, name: string, kind = 'stock', recipe: unknown[] = []) =>
  db.query('SELECT public.save_inventory_item($1, $2, $3, $4, $5, $6)', [shop, id, kind, name, 'unit', JSON.stringify(recipe)]);
const document = (id: string, kind: string, lines: unknown[], extra: Record<string, unknown> = {}) =>
  db.query('SELECT public.record_inventory_document($1, $2, $3)', [
    shop, id, JSON.stringify({ kind, business_date: day, lines, ...extra }),
  ]);
const line = (item_id: string, quantity: string, unit_price_paisa: number) => ({ item_id, quantity, unit_price_paisa });
const balance = () => db.query('SELECT balance_paisa FROM public.payment_accounts WHERE id = $1', [account]);

beforeAll(async () => {
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, raw_user_meta_data jsonb DEFAULT '{}'::jsonb);
    CREATE TABLE auth.mfa_factors (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, status text);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_user::text $$;
    CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
      SELECT jsonb_build_object('aal', current_setting('request.jwt.claim.aal', true))
    $$;
    GRANT USAGE ON SCHEMA auth TO authenticated;
  `);
  // Match production migration history. The legacy authorization proposal and
  // multi-chat migration are present in Git but are not applied on the linked project.
  for (const file of readdirSync(migrations).sort()) {
    if (!file.endsWith('.sql') || /^20261017062800|^20261117054753/.test(file)) continue;
    await db.exec(readFileSync(new URL(file, migrations), 'utf8'));
  }
  await db.query("INSERT INTO auth.users(id,email) VALUES ($1,'owner@example.test'),($2,'other@example.test'),($3,'cashier@example.test')",
    [owner, otherOwner, cashier]);
  const shops = await db.query<{ id: string; organization_id: string }>(
    'SELECT id, organization_id FROM public.profiles WHERE id IN ($1,$2)', [owner, otherOwner]);
  shop = shops.rows.find(row => row.id === owner)!.organization_id;
  otherShop = shops.rows.find(row => row.id === otherOwner)!.organization_id;
  await db.query("INSERT INTO public.organization_members(organization_id,user_id,role) VALUES ($1,$2,'CASHIER')", [shop, cashier]);
  await db.query("UPDATE public.profiles SET organization_id = $1, role = 'CASHIER' WHERE id = $2", [shop, cashier]);
  const accounts = await db.query<{ id: string; organization_id: string }>(
    'SELECT id, organization_id FROM public.payment_accounts WHERE organization_id IN ($1,$2) AND is_default', [shop, otherShop]);
  account = accounts.rows.find(row => row.organization_id === shop)!.id;
  await identity(owner);
}, 60_000);

afterAll(async () => { await db.close(); });


const events=async()=> (await db.query<{events:import('../src/lib/reportAnalytics').ProfitEvent[]}>(
 'SELECT public.shop_period_events($1,$2,$2) AS events',[shop,day])).rows[0].events;
const totalProfit=async()=>calculateReportTotals(profitEventsToRecords(await events())).net_profit_paisa;
describe('shop profit, tickets and total-due settlement',()=>{
 it('accrues 1000 sale - 350 goods - 150 materials - 100 unpaid expense = 400 profit',async()=>{
  await item(paper,'Product');
  const material=randomUUID();await item(material,'Material');
  await item(printing,'Service','service',[{item_id:material,quantity:'1'}]);
  await db.query("SELECT public.save_inventory_party($1,$2,'customer','Buyer'),public.save_inventory_party($1,$3,'vendor','Supplier')",[shop,customer,vendor]);
  await document(randomUUID(),'opening',[line(paper,'1',35000),line(material,'1',15000)]);
  await document(sale,'sale',[line(paper,'1',50000),line(printing,'1',50000)],{party_id:customer});
  const bill=randomUUID();
  const payload={party_id:vendor,amount:'10000',paid:'0',date:day,due_date:day,reference:'Rent'};
  await db.query('SELECT public.record_business_bill($1,$2,$3)',[shop,bill,JSON.stringify(payload)]);
  await db.query('SELECT public.record_business_bill($1,$2,$3)',[shop,bill,JSON.stringify(payload)]);
  expect(await totalProfit()).toBe(40000);
  expect((await balance()).rows[0]).toEqual({balance_paisa:0});
  const costs=await events();
  expect(costs.reduce((sum,row)=>sum+row.cogs_paisa,0)).toBe(35000);
  expect(costs.reduce((sum,row)=>sum+row.material_cost_paisa,0)).toBe(15000);
 });
 it('settles total due once without re-recording sale or profit, and rejects overpayment',async()=>{
  const key=randomUUID();const payload=JSON.stringify({party_id:customer,amount:'40000',account_id:account,date:day});
  await db.query('SELECT public.settle_party_due($1,$2,$3)',[shop,key,payload]);
  await db.query('SELECT public.settle_party_due($1,$2,$3)',[shop,key,payload]);
  expect((await balance()).rows).toEqual([{balance_paisa:40000}]);
  expect(await totalProfit()).toBe(40000);
  const position=(await db.query<{data:{contact:{dueMinor:string}}}>('SELECT public.party_read($1,$2) AS data',[shop,JSON.stringify({partyId:customer})])).rows[0].data;
  expect(position.contact.dueMinor).toBe('60000');
  await expect(db.query('SELECT public.settle_party_due($1,$2,$3)',[shop,randomUUID(),JSON.stringify({party_id:customer,amount:'60001',account_id:account,date:day})])).rejects.toThrow('exceeds');
 });
 it('counts only ticket service fee as revenue and carries ticket price as supplier udhaar',async()=>{
  const id=randomUUID();const payload={ticket:'200000',fee:'10000',received:210000,supplier_id:vendor,customer_id:customer,date:day,account_id:account};
  await db.query('SELECT public.record_ticket_booking($1,$2,$3)',[shop,id,JSON.stringify(payload)]);
  await db.query('SELECT public.record_ticket_booking($1,$2,$3)',[shop,id,JSON.stringify(payload)]);
  expect(await totalProfit()).toBe(50000);
  expect((await balance()).rows).toEqual([{balance_paisa:250000}]);
  const result=(await db.query<{data:{payables:{amount:string}}}>('SELECT public.party_read($1,$2) AS data',[shop,JSON.stringify({obligations:true})])).rows[0].data;
  expect(result.payables.amount).toBe('210000');
  const payment=randomUUID();
  await db.query('SELECT public.settle_party_due($1,$2,$3)',[shop,payment,JSON.stringify({party_id:vendor,amount:'210000',account_id:account,date:day})]);
  expect(await totalProfit()).toBe(50000);
  expect((await balance()).rows).toEqual([{balance_paisa:40000}]);
 });
 it('does not deduct owner withdrawals from profit',async()=>{
  await db.query(`INSERT INTO public.transactions(organization_id,type,amount_paisa,account_id,business_date,device_entry_time,raw_text,created_by,created_by_name,idempotency_key)
   VALUES($1,'withdrawal',5000,$2,$3,now(),'Owner withdrawal',$4,'Owner',$5)`,[shop,account,day,owner,randomUUID()]);
  expect(await totalProfit()).toBe(50000);
 });
 it('never exposes a different shop through analytics or new views',async()=>{
  await identity(otherOwner);
  await expect(db.query('SELECT public.shop_period_events($1,$2,$2)',[shop,day])).rejects.toThrow('membership');
  expect((await db.query('SELECT id FROM public.ticket_bookings WHERE organization_id=$1',[shop])).rows).toEqual([]);
  await expect(db.query('SELECT * FROM public.shop_history_read($1)',[shop])).rejects.toThrow('owner');
  await identity(owner);
 });
});

describe('safe stock corrections',()=>{
 it('accepts a backdated purchase for untouched stock, preserves cost history, and atomically corrects its sale',async()=>{
  const product=randomUUID(),bill=randomUUID(),invoice=randomUUID();await item(product,'New notebook');
  const post=(key:string,payload:unknown)=>db.query('SELECT public.record_shop_document($1,$2,$3)',[shop,key,JSON.stringify(payload)]);
  await post(bill,{kind:'purchase',business_date:'2026-01-09',lines:[line(product,'5',200)],paid_paisa:1000,account_id:account});
  await post(invoice,{kind:'sale',business_date:day,lines:[line(product,'1',1000)],paid_paisa:1000,account_id:account});
  const before=(await balance()).rows;
  const correctionDate=(await db.query<{date:string}>('SELECT current_date::text AS date')).rows[0].date;
  const failed=randomUUID();
  await expect(db.query('SELECT public.correct_shop_document($1,$2,$3)',[shop,failed,JSON.stringify({kind:'sale',business_date:correctionDate,lines:[line(product,'100',1000)],paid_paisa:100000,account_id:account,correction:{document_id:invoice,payment_revision:1,reason:'Wrong quantity'}})])).rejects.toThrow('Insufficient stock');
  expect((await balance()).rows).toEqual(before);
  expect((await db.query('SELECT id FROM inventory_document_reversals WHERE document_id=$1',[invoice])).rows).toEqual([]);
  const correction=randomUUID(),payload={kind:'sale',business_date:correctionDate,lines:[line(product,'2',1000)],paid_paisa:2000,account_id:account,correction:{document_id:invoice,payment_revision:1,reason:'Wrong quantity'}};
  await db.query('SELECT public.correct_shop_document($1,$2,$3)',[shop,correction,JSON.stringify(payload)]);
  await db.query('SELECT public.correct_shop_document($1,$2,$3)',[shop,correction,JSON.stringify(payload)]);
  expect((await db.query('SELECT quantity,value_paisa FROM inventory_items WHERE id=$1',[product])).rows).toEqual([{quantity:'3.0000',value_paisa:600}]);
  expect((await db.query('SELECT original_document FROM inventory_corrections WHERE id=$1',[correction])).rows).toEqual([{original_document:invoice}]);
  const unrelated=randomUUID();await item(unrelated,'Untouched item after correction');
  await post(randomUUID(),{kind:'purchase',business_date:'2026-01-08',lines:[line(unrelated,'1',100)],paid_paisa:100,account_id:account});
  await expect(post(randomUUID(),{kind:'purchase',business_date:'2026-01-09',lines:[line(product,'1',500)],paid_paisa:500,account_id:account})).rejects.toThrow('Later activity');
 });
});

describe('other income classification',()=>{
 it('keeps other income out of Sales while preserving its cash and profit',async()=>{
  const before=calculateReportTotals(profitEventsToRecords(await events()));
  const draft=randomUUID();
  await db.query(`INSERT INTO transaction_drafts(id,organization_id,type,amount_paisa,business_date,device_entry_time,raw_text,created_by,created_by_name,idempotency_key,entry_origin)
    VALUES($1,$2,'income',1234,$3,now(),'Other income',$4,'Owner',$5,'other_income')`,[draft,shop,day,owner,randomUUID()]);
  await db.query('SELECT public.post_transaction_draft($1,$2)',[draft,account]);
  const records=profitEventsToRecords(await events());
  const other=records.find(row=>row.raw_text==='Uncategorized'&&row.revenue_class==='other_income');
  expect(other?.amount_paisa).toBe(1234);
  expect(calculateReportTotals(records).net_profit_paisa).toBe(before.net_profit_paisa+1234);
  expect((await import('../src/lib/profitEvents')).calculateSales(records)).toBe(before.income_paisa);
 });
});

it('keeps the backup manifest synchronized with every current public table',async()=>{
 const tables=await db.query<{tablename:string}>("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename");
 expect(BACKUP_TABLES.map(row=>row.name).sort()).toEqual(tables.rows.map(row=>row.tablename));
});

it('undoes a total-due receipt once without changing sales profit',async()=>{
 const statement=(await db.query<{data:{payments:{id:string;amountMinor:string;stockDocumentId:string|null;voidedAt:string|null}[]}}>('SELECT public.party_read($1,$2) AS data',[shop,JSON.stringify({partyId:customer})])).rows[0].data;
 const receipt=statement.payments.find(row=>!row.stockDocumentId&&!row.voidedAt)!;
 const before=(await balance()).rows[0] as {balance_paisa:number},profit=await totalProfit();
 const operation=randomUUID(),payload=JSON.stringify({partyId:customer,id:receipt.id,reason:'Incorrect receipt'});
 await db.query("SELECT public.party_write($1,$2,'VOID_PAYMENT',$3)",[shop,operation,payload]);
 await db.query("SELECT public.party_write($1,$2,'VOID_PAYMENT',$3)",[shop,operation,payload]);
 expect((await balance()).rows).toEqual([{balance_paisa:before.balance_paisa-Number(receipt.amountMinor)}]);expect(await totalProfit()).toBe(profit);
});
it('allows ticket cancellation after its supplier payment was safely reversed',async()=>{
 const statement=(await db.query<{data:{payments:{id:string;stockDocumentId:string|null;voidedAt:string|null}[]}}>('SELECT public.party_read($1,$2) AS data',[shop,JSON.stringify({partyId:vendor})])).rows[0].data;
 const receipt=statement.payments.find(row=>!row.stockDocumentId&&!row.voidedAt)!;
 await db.query("SELECT public.party_write($1,$2,'VOID_PAYMENT',$3)",[shop,randomUUID(),JSON.stringify({partyId:vendor,id:receipt.id,reason:'Supplier refunded ticket'})]);
 const ticket=(await db.query<{id:string}>('SELECT id FROM ticket_bookings WHERE organization_id=$1',[shop])).rows[0];
 const revision=(await db.query<{payment_revision:number}>('SELECT payment_revision FROM inventory_document_balances WHERE id=$1',[ticket.id])).rows[0].payment_revision;
 const before=await totalProfit();
 await db.query('SELECT public.reverse_shop_document($1,$2,$3,$4,$5)',[shop,randomUUID(),ticket.id,'Ticket cancelled',revision]);
 expect(await totalProfit()).toBe(before-10000);
});

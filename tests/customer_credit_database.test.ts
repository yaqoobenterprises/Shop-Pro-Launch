// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { calculateReportTotals } from '../src/lib/reportTotals';
import { assertReportTotals } from '../src/lib/reportReconciliation';
import { buildReportsWorkbook } from '../src/components/reports/buildReportsWorkbook';
import type { Transaction } from '../src/types/ledger';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const db = new PGlite({ extensions: { uuid_ossp } });
const owner = randomUUID(), cashier = randomUUID(), other = randomUUID();
let shop: string, account: string, otherAccount: string;
const day = '2026-01-10';
type Contact = { id: string; name: string; dueMinor: string; advanceMinor: string; version: number };
type Receipt = { customer: Contact; documentId: string | null; paymentId: string | null; operation: string };
const value = async <T>(sql: string, args: unknown[] = []) => (await db.query<{ result: T }>(sql, args)).rows[0].result;
async function identity(id = owner, aal = 'aal1') {
  await db.exec('SET ROLE authenticated');
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.aal',$2,false)", [id,aal]);
}
const write = (action: string, data: object, operation = randomUUID()) => value<Receipt>(
  'SELECT public.customer_credit_write($1,$2,$3) AS result', [operation,action,JSON.stringify(data)]);
const create = (extra: object = {}) => write('CREATE', { name: `Customer ${randomUUID()}`, ...extra });
const sale = (customerId: string, amountMinor = '500000', extra: object = {}) =>
  write('SALE', { customerId,amountMinor,date: day, ...extra });
const receive = (customerId: string, amountMinor: string, extra: object = {}) =>
  write('RECEIVE', { customerId,amountMinor,date: day,accountId: account, ...extra });
const detail = (customerId: string, extra: object = {}) => value<{
  contact: Contact; history: { id: string; remainingMinor: string; runningMinor: string; kind: string }[];
  hasMore: boolean; cursor: object | null;
}>('SELECT public.customer_credit_read($1) AS result', [JSON.stringify({ customerId,...extra })]);
const report = (name: string) => value<{ report: { totals: {
  income_paisa: number; customer_receipts_paisa: number; credit_sales_paisa: number; transaction_count: number;
} } }>('SELECT public.cashbook_read_report($1) AS result', [JSON.stringify({ endDate: '2099-01-01',searchQuery: name })]);
const balance = () => value<string>('SELECT balance_paisa::text AS result FROM public.payment_accounts WHERE id=$1', [account]);

beforeAll(async () => {
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,raw_user_meta_data jsonb DEFAULT '{}');
    CREATE TABLE auth.mfa_factors(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid,status text);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_user::text $$;
    CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT jsonb_build_object('aal',current_setting('request.jwt.claim.aal',true)) $$;
    GRANT USAGE ON SCHEMA auth TO authenticated;`);
  const dir = new URL('../supabase/migrations/', import.meta.url);
  for (const file of readdirSync(dir).sort()) {
    if (!file.endsWith('.sql') || /^20261017062800|^20261117054753/.test(file)) continue;
    await db.exec(readFileSync(new URL(file,dir),'utf8'));
  }
  await db.exec(readFileSync(new URL('../supabase/drafts/supplier-credit.sql',import.meta.url),'utf8'));
  await db.query("INSERT INTO auth.users(id,email) VALUES($1,'credit-owner@test.local'),($2,'cashier@test.local'),($3,'other@test.local')", [owner,cashier,other]);
  shop = await value('SELECT organization_id AS result FROM public.profiles WHERE id=$1',[owner]);
  account = await value('SELECT id AS result FROM public.payment_accounts WHERE organization_id=$1 AND is_default',[shop]);
  otherAccount = await value('SELECT id AS result FROM public.payment_accounts WHERE organization_id=(SELECT organization_id FROM public.profiles WHERE id=$1) AND is_default',[other]);
  await db.query("INSERT INTO public.organization_members(organization_id,user_id,role) VALUES($1,$2,'CASHIER')",[shop,cashier]);
  await db.query('UPDATE public.profiles SET organization_id=$1 WHERE id=$2',[shop,cashier]);
  await identity();
},60_000);
afterAll(async () => { await db.close(); });

describe('Customer credit posting and reporting', () => {
  it('exposes invoker RPCs with guarded private implementations and no anonymous grants', async () => {
    const functions = await db.query<{ schema: string; name: string; definer: boolean; authenticated: boolean; anonymous: boolean }>(`
      SELECT n.nspname AS schema,p.proname AS name,p.prosecdef AS definer,
        has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated,
        has_function_privilege('anon',p.oid,'EXECUTE') AS anonymous
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname IN ('public','private') AND p.proname IN ('customer_credit_read','customer_credit_write')
      ORDER BY n.nspname,p.proname`);
    expect(functions.rows).toEqual(['private','public'].flatMap(schema =>
      ['customer_credit_read','customer_credit_write'].map(name => ({
        schema,name,definer:schema==='private',authenticated:true,anonymous:false,
      }))));
  });

  it('records opening balances without cash or income', async () => {
    const before = await balance();
    const due = await create({ openingMinor:'250000',openingDirection:'DUE',date:day });
    const advance = await create({ openingMinor:'100000',openingDirection:'ADVANCE',date:day });
    expect(due.customer.dueMinor).toBe('250000');
    expect(advance.customer.advanceMinor).toBe('100000');
    expect(await balance()).toBe(before);
    expect((await report(due.customer.name)).report.totals.income_paisa).toBe(0);
  });

  it('recognises a completed credit sale once and posts only the amount paid', async () => {
    const { customer } = await create();
    const before = BigInt(await balance());
    const posted = await sale(customer.id,'500000',{ paidMinor:'200000',accountId:account });
    expect(posted.customer.dueMinor).toBe('300000');
    expect(BigInt(await balance())-before).toBe(200000n);
    expect((await report(customer.name)).report.totals).toMatchObject({ income_paisa:500000,credit_sales_paisa:500000,customer_receipts_paisa:200000 });
    await receive(customer.id,'100000');
    expect((await detail(customer.id)).contact.dueMinor).toBe('200000');
    expect((await report(customer.name)).report.totals).toMatchObject({ income_paisa:500000,customer_receipts_paisa:300000 });
    expect(BigInt(await balance())-before).toBe(300000n);
  });

  it('allocates oldest debt first, retains overpayment and applies it to the next sale', async () => {
    const { customer } = await create();
    const first = await sale(customer.id,'100000',{ date:'2026-01-01' });
    const second = await sale(customer.id,'200000',{ date:'2026-01-02' });
    await receive(customer.id,'150000');
    let state = await detail(customer.id);
    expect(state.history.find(row=>row.id===first.documentId)?.remainingMinor).toBe('0');
    expect(state.history.find(row=>row.id===second.documentId)?.remainingMinor).toBe('150000');
    await receive(customer.id,'250000');
    state = await detail(customer.id);
    expect(state.contact).toMatchObject({ dueMinor:'0',advanceMinor:'100000' });
    const before = await balance();
    const next = await sale(customer.id,'150000');
    expect(next.customer).toMatchObject({ dueMinor:'50000',advanceMinor:'0' });
    expect(await balance()).toBe(before);
    expect((await report(customer.name)).report.totals).toMatchObject({ income_paisa:450000,customer_receipts_paisa:400000 });
  });

  it('keeps advance receipts out of income until goods or services are sold', async () => {
    const { customer } = await create();
    await receive(customer.id,'300000');
    expect((await report(customer.name)).report.totals.income_paisa).toBe(0);
    const before = await balance();
    const posted = await sale(customer.id,'200000');
    expect(posted.customer).toMatchObject({ dueMinor:'0',advanceMinor:'100000' });
    expect(await balance()).toBe(before);
    expect((await report(customer.name)).report.totals.income_paisa).toBe(200000);
  });

  it('cancels a payment by reversing cash and reopening debt without changing sale income', async () => {
    const { customer } = await create();
    await sale(customer.id,'120000');
    const before = await balance();
    const receipt = await receive(customer.id,'120000');
    const undone = await write('VOID_PAYMENT',{ customerId:customer.id,entryId:receipt.paymentId,reason:'Wrong receiving account' });
    expect(undone.customer.dueMinor).toBe('120000');
    expect(await balance()).toBe(before);
    expect((await report(customer.name)).report.totals).toMatchObject({ income_paisa:120000,customer_receipts_paisa:0 });
  });

  it('cancels a sale without refunding cash and preserves paid money as advance', async () => {
    const { customer } = await create();
    const posted = await sale(customer.id,'80000',{ paidMinor:'80000',accountId:account });
    const before = await balance();
    const cancelled = await write('VOID_DOCUMENT',{ customerId:customer.id,entryId:posted.documentId,reason:'Sale entered twice' });
    expect(cancelled.customer).toMatchObject({ dueMinor:'0',advanceMinor:'80000' });
    expect(await balance()).toBe(before);
    expect((await report(customer.name)).report.totals).toMatchObject({ income_paisa:0,customer_receipts_paisa:80000 });
  });

  it('replays a lost acknowledgement without duplicate money, documents or allocations', async () => {
    const { customer } = await create();
    const operation = randomUUID();
    const data = { customerId:customer.id,amountMinor:'50000',date:day,paidMinor:'20000',accountId:account };
    const first = await write('SALE',data,operation);
    const before = await balance();
    expect(await write('SALE',data,operation)).toEqual(first);
    expect(await balance()).toBe(before);
    expect((await detail(customer.id)).history).toHaveLength(2);
    await expect(write('SALE',{ ...data,amountMinor:'60000' },operation)).rejects.toThrow('different details');
  });

  it('rejects invalid amounts, future dates and accounts belonging to another shop atomically', async () => {
    const { customer } = await create();
    const before = await balance();
    for (const amountMinor of ['0','-100','1.5','100000000000000']) {
      await expect(sale(customer.id,amountMinor)).rejects.toThrow();
    }
    await expect(sale(customer.id,'100',{ date:'2099-01-01' })).rejects.toThrow();
    await expect(sale(customer.id,'100',{ dueDate:'2025-01-01' })).rejects.toThrow();
    await expect(sale(customer.id,'100',{ paidMinor:'100',accountId:otherAccount })).rejects.toThrow();
    expect((await detail(customer.id)).history).toHaveLength(0);
    expect(await balance()).toBe(before);
  });

  it('exposes both source types through history, filters, income and export pages', async () => {
    const { customer } = await create();
    await sale(customer.id,'150000',{ paidMinor:'50000',accountId:account });
    const page = await value<{ records:{ type:string; source_kind:string }[]; count:number }>(
      'SELECT public.cashbook_activity_page($1,0,50) AS result',[JSON.stringify({ searchQuery:customer.name })]);
    expect(page.count).toBe(2);
    expect(page.records.map(row=>row.type).sort()).toEqual(['customer_receipt','income']);
    const exported = await value<{ records:{ source_kind:string }[] }>('SELECT public.cashbook_read_page($1) AS result',
      [JSON.stringify({ searchQuery:customer.name,type:'income' })]);
    expect(exported.records).toHaveLength(1);
    expect(exported.records[0].source_kind).toBe('credit_sale');
    const history = await detail(customer.id);
    expect(history.history[0].runningMinor).toBe('100000');
  });

  it('reconciles the SQL report, revision-pinned activity and exported credit amounts', async () => {
    const { customer } = await create();
    await sale(customer.id,'500000');
    await receive(customer.id,'200000');
    const filters = JSON.stringify({ startDate:day,endDate:day,status:'active',searchQuery:customer.name });
    const saved = await value<{ revision:string; report:{ totals:ReturnType<typeof calculateReportTotals>; trend:[] } }>(
      'SELECT public.cashbook_read_report($1) AS result',[filters]);
    const page = await value<{ records:Transaction[]; next:unknown }>(
      'SELECT public.cashbook_read_page($1,$2) AS result',[filters,saved.revision]);
    expect(page.next).toBeNull();
    assertReportTotals(calculateReportTotals(page.records),saved.report.totals);
    const workbook = buildReportsWorkbook({ transactions:page.records,categories:[],fromDate:day,toDate:day,
      type:'all',categoryId:'all',trend:saved.report.trend,grouping:'day',totals:saved.report.totals });
    const summary = workbook.sheets[0].rows;
    expect(summary.find(row=>row.values[0]==='Income')?.values[1]).toBe(5000);
    expect(summary.find(row=>row.values[0]==='Customer payments / advances')?.values[1]).toBe(2000);
    expect(workbook.sheets[1].rows.map(row=>row.values[7]).sort()).toEqual([0,2000]);
  });

  it('invalidates a report revision even for a completely unpaid sale', async () => {
    const { customer } = await create();
    const revision = await value<{ revision:string }>('SELECT public.cashbook_read_revision() AS result');
    await sale(customer.id,'10000');
    await expect(value('SELECT public.cashbook_read_page($1,$2) AS result',['{}',revision.revision])).rejects.toMatchObject({ code:'PT409' });
  });

  it('keeps monthly summaries, account filters and receipt-only reports consistent', async () => {
    const { customer } = await create();
    await sale(customer.id,'460000',{ paidMinor:'110000',accountId:account });
    const filters={ startDate:day,endDate:day,categoryId:'all',accountId:'all',type:'all',searchQuery:customer.name };
    const all=await value<{ report:{ totals:{ income_paisa:number; customer_receipts_paisa:number } } }>(
      'SELECT public.cashbook_read_report($1) AS result',[JSON.stringify(filters)]);
    expect(all.report.totals).toMatchObject({ income_paisa:460000,customer_receipts_paisa:110000 });
    const cashOnly=await value<{ records:{ type:string }[] }>('SELECT public.cashbook_read_page($1) AS result',
      [JSON.stringify({ ...filters,accountId:account })]);
    expect(cashOnly.records.map(row=>row.type)).toEqual(['customer_receipt']);
    const monthly=await value<{ rows:{ income_paisa:number }[] }>('SELECT public.cashbook_monthly_summary(2026,1) AS result');
    const report=await value<{ report:{ totals:{ income_paisa:number } } }>(
      'SELECT public.cashbook_read_report($1) AS result',[JSON.stringify({ startDate:'2026-01-01',endDate:'2026-01-31' })]);
    expect(monthly.rows[0].income_paisa).toBe(report.report.totals.income_paisa);
  });

  it('blocks stale edits and archives only settled customers while retaining history', async () => {
    const { customer } = await create();
    const data={ customerId:customer.id,version:customer.version,name:'Renamed customer',phone:'03000000000' };
    const updated=await write('EDIT',data);
    await expect(write('EDIT',data)).rejects.toMatchObject({ code:'PT409' });
    await sale(customer.id,'1000');
    await expect(write('ARCHIVE',{ customerId:customer.id,version:updated.customer.version })).rejects.toThrow('Clear the outstanding');
    await receive(customer.id,'1000');
    const archived=await write('ARCHIVE',{ customerId:customer.id,version:updated.customer.version });
    await expect(sale(customer.id,'1000')).rejects.toThrow('Restore this customer');
    const restored=await write('RESTORE',{ customerId:customer.id,version:archived.customer.version });
    expect(restored.customer.name).toBe('Renamed customer');
    expect((await detail(customer.id)).history).toHaveLength(2);
  });

  it('pages complete history with stable cursors and rejects a changed snapshot', async () => {
    const { customer } = await create();
    for (let n=0;n<51;n++) await sale(customer.id,'100',{ reference:`Entry ${n+1}` });
    const first=await detail(customer.id);
    expect(first.history).toHaveLength(50);
    expect(first.hasMore).toBe(true);
    const second=await detail(customer.id,{ historyAfter:first.cursor });
    expect(second.history).toHaveLength(1);
    expect(new Set([...first.history,...second.history].map(row=>row.id)).size).toBe(51);
    const version=await value<{ revision:string }>('SELECT public.cashbook_read_revision() AS result');
    await receive(customer.id,'1');
    await expect(detail(customer.id,{ historyAfter:first.cursor,revision:version.revision })).rejects.toMatchObject({ code:'PT409' });
  });

  it('lists search results, last activity, overdue amounts and advances without mixing customers', async () => {
    const { customer } = await create();
    await sale(customer.id,'2000',{ date:'2026-01-01',dueDate:'2026-01-02' });
    await receive(customer.id,'5000');
    const result=await value<{ rows:(Contact & { lastActivityDate:string })[]; summary:{ advanceMinor:string } }>(
      'SELECT public.customer_credit_read($1) AS result',[JSON.stringify({ search:customer.name })]);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({ dueMinor:'0',advanceMinor:'3000',lastActivityDate:day });
    const another=await create();
    expect((await detail(another.customer.id)).contact).toMatchObject({ dueMinor:'0',advanceMinor:'0' });
  });

  it('enforces shop membership, cashier restrictions and MFA', async () => {
    const { customer } = await create();
    await identity(other);
    await expect(sale(customer.id)).rejects.toThrow('Customer not found');
    await expect(detail(customer.id)).rejects.toThrow('Customer not found');
    await identity(cashier);
    await expect(create()).rejects.toMatchObject({ code:'42501' });
    await expect(detail(customer.id)).rejects.toMatchObject({ code:'42501' });
    await db.exec('RESET ROLE');
    await db.query("INSERT INTO auth.mfa_factors(user_id,status) VALUES($1,'verified')",[owner]);
    await identity();
    await expect(create()).rejects.toMatchObject({ code:'42501' });
    await identity(owner,'aal2');
    expect((await create()).customer.id).toBeTruthy();
    await db.exec('RESET ROLE');
    await db.query('DELETE FROM auth.mfa_factors WHERE user_id=$1',[owner]);
    await identity();
  });

  it('reconciles every cash balance with the signed account movement ledger', async () => {
    const posted = await value<string>('SELECT coalesce(sum(amount_paisa),0)::text AS result FROM public.account_ledger_entries WHERE account_id=$1',[account]);
    expect(await balance()).toBe(posted);
  });
});

describe('Supplier expense and settlement candidate', () => {
  type SupplierReceipt = { supplier: Contact; documentId: string | null; paymentId: string | null; operation: string };
  const post = (action: string, data: object, operation = randomUUID()) => value<SupplierReceipt>(
    'SELECT public.supplier_credit_write($1,$2,$3) AS result', [operation,action,JSON.stringify(data)]);
  const supplier = () => post('CREATE',{ name: 'Synthetic supplier '+randomUUID() });
  const supplierReport = (name: string) => value<{report:{totals:{expense_paisa:number;credit_bills_paisa:number;supplier_payments_paisa:number;net_profit_paisa:number}}}>(
    'SELECT public.cashbook_read_report($1) AS result',[JSON.stringify({endDate:'2099-01-01',searchQuery:name})]);
  it('recognizes only the operating expense, pays cash once and allocates partial settlement', async () => {
    const {supplier: contact}=await supplier();
    const before=BigInt(await balance());
    const first=await post('BILL',{supplierId:contact.id,classification:'OPERATING_EXPENSE',amountMinor:'500000',paidMinor:'100000',accountId:account,date:day});
    expect(first.supplier.dueMinor).toBe('400000');
    const operation=randomUUID(), payment={supplierId:contact.id,amountMinor:'200000',accountId:account,date:day};
    const receipt=await post('PAY',payment,operation);
    expect(receipt.supplier.dueMinor).toBe('200000');
    expect(await post('PAY',payment,operation)).toEqual(receipt);
    expect(BigInt(await balance())-before).toBe(-300000n);
    const totals = (await supplierReport(contact.name)).report.totals;
    expect(totals).toMatchObject({ expense_paisa:500000,credit_bills_paisa:500000,supplier_payments_paisa:300000,net_profit_paisa:-500000 });
    const page = await value<{records:Transaction[]}>('SELECT public.cashbook_read_page($1) AS result',[JSON.stringify({searchQuery:contact.name,status:'active'})]);
    assertReportTotals(calculateReportTotals(page.records), totals as ReturnType<typeof calculateReportTotals>);
    const workbook = buildReportsWorkbook({ transactions:page.records,categories:[],fromDate:day,toDate:day,type:'all',categoryId:'all',trend:[],grouping:'day' });
    expect(workbook.sheets[1].rows.map(row=>row.values[7]).sort((a,b)=>Number(a)-Number(b))).toEqual([-2000,-1000,0]);
    const reversed=await post('VOID_PAYMENT',{supplierId:contact.id,entryId:receipt.paymentId,reason:'Incorrect payment'});
    expect(reversed.supplier.dueMinor).toBe('400000');
    expect(BigInt(await balance())-before).toBe(-100000n);
  });
  it('rejects inventory or unclassified bills and customer/cross-shop mutations', async () => {
    const {supplier: contact}=await supplier(), {customer}=await create();
    const before=await balance();
    await expect(post('BILL',{supplierId:contact.id,amountMinor:'10000',date:day})).rejects.toThrow(/operating expense/i);
    await expect(post('BILL',{supplierId:customer.id,classification:'OPERATING_EXPENSE',amountMinor:'10000',date:day})).rejects.toThrow();
    await expect(post('PAY',{supplierId:contact.id,amountMinor:'10000',date:day,accountId:otherAccount})).rejects.toThrow();
    expect(await balance()).toBe(before);
    await identity(cashier);
    try { await expect(post('CREATE',{name:'Forbidden supplier'})).rejects.toThrow(); }
    finally { await identity(); }
  });
  it('preserves opening obligations without changing cash or profit', async () => {
    const before=await balance();
    const receipt=await post('CREATE',{name:'Opening supplier '+randomUUID(),openingMinor:'250000',openingDirection:'DUE',date:day});
    expect(receipt.supplier.dueMinor).toBe('250000');
    expect(await balance()).toBe(before);
    expect((await supplierReport(receipt.supplier.name)).report.totals.expense_paisa).toBe(0);
  });
});

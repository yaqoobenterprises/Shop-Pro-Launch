// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { calculateReportTotals } from '../src/lib/reportTotals';
import { assertReportBreakdowns, assertReportTotals } from '../src/lib/reportReconciliation';
import { postedAccountChange } from '../src/lib/receiptPresentation';
import type { Transaction } from '../src/types/ledger';
import type { ReportTrendBucket, ReportCategoryBucket } from '../src/lib/reportAnalytics';

const db = new PGlite({ extensions: { uuid_ossp } });
const owner = randomUUID(), cashier = randomUUID(), other = randomUUID();
let shop: string, account: string;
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
  await db.query("INSERT INTO auth.users(id,email) VALUES($1,'credit-owner@test.local'),($2,'cashier@test.local'),($3,'other@test.local')", [owner,cashier,other]);
  shop = await value('SELECT organization_id AS result FROM public.profiles WHERE id=$1',[owner]);
  account = await value('SELECT id AS result FROM public.payment_accounts WHERE organization_id=$1 AND is_default',[shop]);
  await db.query("INSERT INTO public.organization_members(organization_id,user_id,role) VALUES($1,$2,'CASHIER')",[shop,cashier]);
  await db.query('UPDATE public.profiles SET organization_id=$1 WHERE id=$2',[shop,cashier]);
  await identity();
},60_000);
afterAll(async () => { await db.close(); });
describe('Simple double-entry account ledgers', () => {
  type Catalog = { accounts: { accountNumber: string; name: string; sourceId: string; scope: string }[] };
  type Ledger = { openingMinor: string; debitMinor: string; creditMinor: string; closingMinor: string; count: number; hasMore: boolean; cursor: string; revision: string; rows: { debitMinor: string; creditMinor: string; balanceMinor: string; debitNumber: string; creditNumber: string }[] };
  const catalog = (search = '') => value<Catalog>('SELECT public.simple_account_ledger($1) AS result',[JSON.stringify({mode:'catalog',search})]);
  const ledger = (accountNumber:string, extra:object={}) => value<Ledger>('SELECT public.simple_account_ledger($1) AS result',[JSON.stringify({ mode:'ledger',accountNumber,...extra })]);
  const code = async (id:string) => {
    const found=(await catalog(id)).accounts.find(a=>a.sourceId===id);
    expect(found).toBeDefined();
    return found!.accountNumber;
  };
  it('generates individual and control balances, with date opening and exact running totals', async () => {
    const {customer}=await create({openingMinor:'5000',openingDirection:'DUE',date:'2026-01-01'});
    const number=await code(customer.id);
    expect(number).toMatch(/^1100-/);
    const before=await ledger('1100');
    await sale(customer.id,'10000');
    await receive(customer.id,'4000');
    const after=await ledger('1100');
    expect(BigInt(after.closingMinor)-BigInt(before.closingMinor)).toBe(6000n);
    const result=await ledger(number,{from:day,to:day});
    expect(result).toMatchObject({ openingMinor:'5000',debitMinor:'10000',creditMinor:'4000',closingMinor:'11000' });
    expect(result.rows.map(row=>row.balanceMinor)).toEqual(['15000','11000']);
    const full=await ledger(number,{to:day});
    expect(full).toMatchObject({openingMinor:'0',debitMinor:'15000',creditMinor:'4000',closingMinor:'11000'});
    expect(full.rows.every(row=>row.debitNumber!==row.creditNumber)).toBe(true);
    await receive(customer.id,'15000');
    expect((await ledger(number)).closingMinor).toBe('-4000');
    await sale(customer.id,'6000');
    expect((await ledger(number)).closingMinor).toBe('2000');
    expect((await detail(customer.id)).contact.dueMinor).toBe('2000');
    expect((await catalog(number)).accounts.some(a=>a.sourceId===customer.id)).toBe(true);
  });
  it('uses payable credit balances, settlements and advances without counting payments as expense', async () => {
    const post=(action:string,data:object)=>value<{supplier:Contact}>('SELECT public.supplier_credit_write($1,$2,$3) AS result',[randomUUID(),action,JSON.stringify(data)]);
    const {supplier}=await post('CREATE',{name:'Ledger payable '+randomUUID()});
    const number=await code(supplier.id);
    expect(number).toMatch(/^2100-/);
    const before=await ledger('2100');
    await post('BILL',{supplierId:supplier.id,classification:'OPERATING_EXPENSE',amountMinor:'10000',date:day});
    await post('PAY',{supplierId:supplier.id,amountMinor:'4000',accountId:account,date:day});
    expect(await ledger(number,{to:day})).toMatchObject({openingMinor:'0',debitMinor:'4000',creditMinor:'10000',closingMinor:'-6000'});
    expect(BigInt((await ledger('2100')).closingMinor)-BigInt(before.closingMinor)).toBe(-6000n);
    await post('PAY',{supplierId:supplier.id,amountMinor:'9000',accountId:account,date:day});
    expect((await ledger(number)).closingMinor).toBe('3000');
    await post('BILL',{supplierId:supplier.id,classification:'OPERATING_EXPENSE',amountMinor:'4000',date:day});
    expect((await ledger(number)).closingMinor).toBe('-1000');
  });
  it('shows both original and reversal without changing the settled accounting totals', async()=>{
    const {customer}=await create();
    await sale(customer.id,'10000');
    const number=await code(customer.id);
    const receipt=await receive(customer.id,'7000');
    expect((await ledger(number)).closingMinor).toBe('3000');
    await write('VOID_PAYMENT',{customerId:customer.id,entryId:receipt.paymentId,reason:'Wrong entry'});
    const corrected=await ledger(number);
    expect(corrected.closingMinor).toBe('10000');
    expect(corrected.rows).toHaveLength(3);
    expect(corrected.rows.at(-1)?.balanceMinor).toBe('10000');
  });
  const cashBalance=()=>value<string>('SELECT balance_paisa::text AS result FROM public.payment_accounts WHERE id=$1',[account]);
  it('preserves category accounting across reclassification, amount correction and void without a second cash posting', async () => {
    await identity(owner);
    const categories = await db.query<{id:string;name:string}>(
      "SELECT id,name FROM public.categories WHERE organization_id=$1 AND kind='income' AND is_active ORDER BY id LIMIT 2", [shop]);
    const [first, second] = categories.rows;
    const codeFor = async (id:string) => {
      const result = (await catalog(id)).accounts.find(item=>item.sourceId===id);
      expect(result?.accountNumber).toMatch(/^4200-/);
      return result!.accountNumber;
    };
    const firstCode=await codeFor(first.id), secondCode=await codeFor(second.id);
    const before=BigInt(await cashBalance());
    const baselineFirst=BigInt((await ledger(firstCode)).closingMinor);
    const baselineSecond=BigInt((await ledger(secondCode)).closingMinor);
    const draft=await value<string>(`INSERT INTO public.transaction_drafts(organization_id,type,amount_paisa,category_id,business_date,raw_text,created_by,created_by_name,idempotency_key)
      VALUES($1,'income',12345,$2,$3,'Category ledger check',$4,'Synthetic owner',$5) RETURNING id AS result`,[shop,first.id,day,owner,randomUUID()]);
    const tx=await value<{id:string}>('SELECT to_jsonb(public.post_transaction_draft($1,$2)) AS result',[draft,account]);
    expect(BigInt((await ledger(firstCode)).closingMinor)-baselineFirst).toBe(-12345n);
    expect(BigInt(await cashBalance())-before).toBe(12345n);
    await db.query('UPDATE public.transactions SET category_id=$1 WHERE organization_id=$2 AND id=$3',[second.id,shop,tx.id]);
    expect(BigInt((await ledger(firstCode)).closingMinor)-baselineFirst).toBe(0n);
    expect(BigInt((await ledger(secondCode)).closingMinor)-baselineSecond).toBe(-12345n);
    expect(BigInt(await cashBalance())-before).toBe(12345n);
    await db.query('UPDATE public.transactions SET amount_paisa=10000 WHERE organization_id=$1 AND id=$2',[shop,tx.id]);
    expect(BigInt((await ledger(secondCode)).closingMinor)-baselineSecond).toBe(-10000n);
    expect(BigInt(await cashBalance())-before).toBe(10000n);
    await db.query("UPDATE public.transactions SET status='voided',void_reason='Synthetic correction' WHERE organization_id=$1 AND id=$2",[shop,tx.id]);
    expect(BigInt((await ledger(secondCode)).closingMinor)-baselineSecond).toBe(0n);
    expect(BigInt(await cashBalance())-before).toBe(0n);
    await db.query("UPDATE public.categories SET name='Renamed income category',is_active=false WHERE organization_id=$1 AND id=$2",[shop,first.id]);
    expect(await codeFor(first.id)).toBe(firstCode);
  });
  it('keeps category legs when corrections share one database transaction', async () => {
    await identity(owner);
    const categories = await db.query<{id:string}>(
      "SELECT id FROM public.categories WHERE organization_id=$1 AND kind='expense' AND is_active ORDER BY id LIMIT 2", [shop]);
    const [first,second]=categories.rows;
    const firstCode=await code(first.id),secondCode=await code(second.id);
    expect(firstCode).toMatch(/^6300-/);
    const before=BigInt(await cashBalance());
    const baselineFirst=BigInt((await ledger(firstCode)).closingMinor);
    const baselineSecond=BigInt((await ledger(secondCode)).closingMinor);
    const draft=await value<string>(`INSERT INTO public.transaction_drafts(organization_id,type,amount_paisa,category_id,business_date,raw_text,created_by,created_by_name,idempotency_key)
      VALUES($1,'expense',100,$2,$3,'Expense correction check',$4,'Synthetic owner',$5) RETURNING id AS result`,[shop,first.id,day,owner,randomUUID()]);
    const tx=await value<{id:string}>('SELECT to_jsonb(public.post_transaction_draft($1,$2)) AS result',[draft,account]);
    await db.transaction(async connection=>{
      await connection.query('UPDATE public.transactions SET category_id=$1 WHERE id=$2',[second.id,tx.id]);
      await connection.query('UPDATE public.transactions SET amount_paisa=200 WHERE id=$1',[tx.id]);
      await connection.query('UPDATE public.transactions SET category_id=$1 WHERE id=$2',[first.id,tx.id]);
    });
    expect(BigInt((await ledger(firstCode)).closingMinor)-baselineFirst).toBe(200n);
    expect(BigInt((await ledger(secondCode)).closingMinor)-baselineSecond).toBe(0n);
    expect(BigInt(await cashBalance())-before).toBe(-200n);
  });
  it('derives balanced financial statements from the same journal as account ledgers',async()=>{
    await identity(owner);
    type Statements = { organizationId:string; trial:{debitMinor:string;creditMinor:string;openingMinor:string;closingMinor:string};
      income:{incomeMinor:string;expenseMinor:string;netMinor:string};
      position:{assetMinor:string;liabilityMinor:string;equityMinor:string;retainedResultMinor:string;reviewMinor:string};
      accounts:{accountNumber:string;closingMinor:string}[] };
    const statement=()=>value<Statements>('SELECT public.shop_financial_statements($1) AS result',[JSON.stringify({from:day,to:day})]);
    const before=await statement();
    const {customer}=await create();
    await sale(customer.id,'9000');
    await receive(customer.id,'3000');
    const after=await statement();
    expect(after.organizationId).toBe(shop);
    expect(after.trial.debitMinor).toBe(after.trial.creditMinor);
    expect(after.trial.openingMinor).toBe('0');
    expect(after.trial.closingMinor).toBe('0');
    expect(BigInt(after.income.incomeMinor)-BigInt(before.income.incomeMinor)).toBe(9000n);
    expect(after.income.expenseMinor).toBe(before.income.expenseMinor);
    expect(BigInt(after.income.netMinor)-BigInt(before.income.netMinor)).toBe(9000n);
    const position=after.position;
    expect(BigInt(position.assetMinor)).toBe(BigInt(position.liabilityMinor)+BigInt(position.equityMinor)+
      BigInt(position.retainedResultMinor)+BigInt(position.reviewMinor));
    for(const number of ['1100','4000','3000']) {
      expect(after.accounts.find(a=>a.accountNumber===number)?.closingMinor).toBe((await ledger(number,{to:day})).closingMinor);
    }
    await identity(cashier);
    await expect(statement()).rejects.toThrow(/access required/);
    await identity(owner);
  });
  it('records both sides for one person without netting independent obligations',async()=>{
    await identity(owner);
    type Person={id:string;name:string;active:boolean;version:number;receivable:Contact|null;payable:Contact|null};
    type PeopleResult={organizationId:string;operation?:string;person?:Person;people?:Person[]};
    const peopleWrite=(action:string,data:object,operation=randomUUID())=>value<PeopleResult>(
      'SELECT public.people_write($1,$2,$3) AS result',[operation,action,JSON.stringify(data)]);
    const personRead=(id:string)=>value<PeopleResult>('SELECT public.people_read($1) AS result',[JSON.stringify({personId:id})]);
    const operation=randomUUID();
    const profile={name:'Both directions '+randomUUID(),phone:'',notes:''};
    const created=await peopleWrite('CREATE',profile,operation);
    const person=created.person!;
    expect(await peopleWrite('CREATE',profile,operation)).toEqual(created);
    expect(person.receivable).toBeNull();expect(person.payable).toBeNull();
    const initialCash=BigInt(await cashBalance());
    const saleOperation=randomUUID();
    const saleDetails={personId:person.id,amountMinor:'300000',date:day};
    const posted=await peopleWrite('SALE',saleDetails,saleOperation);
    expect(await peopleWrite('SALE',saleDetails,saleOperation)).toEqual(posted);
    await expect(peopleWrite('SALE',{...saleDetails,amountMinor:'300001'},saleOperation)).rejects.toThrow(/different details/);
    await peopleWrite('BILL',{personId:person.id,classification:'OPERATING_EXPENSE',amountMinor:'120000',date:day});
    let result=(await personRead(person.id)).person!;
    expect(result.receivable?.dueMinor).toBe('300000');
    expect(result.payable?.dueMinor).toBe('120000');
    expect(result.receivable?.id).not.toBe(result.payable?.id);
    const receivableId=result.receivable!.id,payableId=result.payable!.id;
    await peopleWrite('RECEIVE',{personId:person.id,amountMinor:'100000',accountId:account,date:day});
    await peopleWrite('PAY',{personId:person.id,amountMinor:'20000',accountId:account,date:day});
    result=(await personRead(person.id)).person!;
    expect(result.receivable?.dueMinor).toBe('200000');
    expect(result.payable?.dueMinor).toBe('100000');
    expect(result.receivable?.id).toBe(receivableId);expect(result.payable?.id).toBe(payableId);
    expect((await ledger(await code(receivableId))).closingMinor).toBe('200000');
    expect((await ledger(await code(payableId))).closingMinor).toBe('-100000');
    expect(BigInt(await cashBalance())-initialCash).toBe(80000n);
    const duplicate=(await peopleWrite('CREATE',profile)).person!;
    expect(duplicate.id).not.toBe(person.id);
    const matching=await value<PeopleResult>('SELECT public.people_read($1) AS result',[JSON.stringify({search:profile.name})]);
    expect(matching.people?.map(item=>item.id).sort()).toEqual([person.id,duplicate.id].sort());
    await peopleWrite('SALE',{personId:duplicate.id,amountMinor:'100',date:day});
    expect((await personRead(duplicate.id)).person?.receivable?.dueMinor).toBe('100');
    await expect(peopleWrite('ARCHIVE',{personId:person.id,version:result.version})).rejects.toThrow(/balance/);
    const renamed=(await peopleWrite('EDIT',{personId:person.id,version:result.version,name:'Updated person',phone:'123',notes:''})).person!;
    expect(renamed.receivable?.name).toBe('Updated person');
    expect(renamed.payable?.name).toBe('Updated person');
    await identity(other);
    await expect(personRead(person.id)).rejects.toThrow(/Person not found/);
    await expect(peopleWrite('SALE',saleDetails)).rejects.toThrow(/Person not found/);
    await identity(owner);
  });
  it('capitalizes cash and partly paid machinery, keeps settlement out of profit and reverses cash purchases',async()=>{
    await identity(owner);
    const initial=BigInt(await cashBalance());
    const statement=()=>value<{income:{netMinor:string};position:{assetMinor:string}}>(
      'SELECT public.shop_financial_statements($1) AS result',[JSON.stringify({from:day,to:day})]);
    const profit=(await statement()).income.netMinor;
    const draft=await value<string>(`INSERT INTO public.transaction_drafts(organization_id,type,amount_paisa,business_date,raw_text,created_by,created_by_name,idempotency_key)
      VALUES($1,'asset_purchase',1000,$2,'Cash machinery',$3,'Synthetic owner',$4) RETURNING id AS result`,[shop,day,owner,randomUUID()]);
    const tx=await value<{id:string}>('SELECT to_jsonb(public.post_transaction_draft($1,$2)) AS result',[draft,account]);
    expect((await ledger('1500')).closingMinor).toBe('1000');
    expect(BigInt(await cashBalance())-initial).toBe(-1000n);
    await db.query("UPDATE public.transactions SET status='voided',void_reason='Duplicate machinery' WHERE id=$1",[tx.id]);
    expect((await ledger('1500')).closingMinor).toBe('0');
    expect(BigInt(await cashBalance())).toBe(initial);
    const create=await value<{person:{id:string}}>('SELECT public.people_write($1,$2,$3) AS result',
      [randomUUID(),'CREATE',JSON.stringify({name:'Equipment seller '+randomUUID()})]);
    const {documentId,supplier}=await value<{documentId:string;supplier:Contact}>('SELECT public.people_write($1,$2,$3) AS result',
      [randomUUID(),'BILL',JSON.stringify({personId:create.person.id,classification:'FIXED_ASSET',amountMinor:'5000',paidMinor:'1500',date:day,accountId:account})]);
    expect(documentId).toBeTruthy();
    expect(supplier.dueMinor).toBe('3500');
    expect((await ledger('1500')).closingMinor).toBe('5000');
    expect(BigInt(await cashBalance())-initial).toBe(-1500n);
    const result=await value<{supplier:Contact}>('SELECT public.people_write($1,$2,$3) AS result',
      [randomUUID(),'PAY',JSON.stringify({personId:create.person.id,amountMinor:'1000',date:day,accountId:account})]);
    expect(result.supplier.dueMinor).toBe('2500');
    expect((await statement()).income.netMinor).toBe(profit);
  });
  const supplierPost=(action:string,data:object,operation=randomUUID())=>value<{supplier:Contact;documentId:string;paymentId:string}>(
    'SELECT public.supplier_credit_write($1,$2,$3) AS result',[operation,action,JSON.stringify(data)]);
  const reportFor=async(name:string)=>{
    const filters=JSON.stringify({startDate:day,endDate:day,searchQuery:name,status:'active'});
    const report=await value<{revision:string;report:{totals:ReturnType<typeof calculateReportTotals>;trend:ReportTrendBucket[];categories:ReportCategoryBucket[]}}>(
      'SELECT public.cashbook_read_report($1) AS result',[filters]);
    const {records}=await value<{records:Transaction[]}>('SELECT public.cashbook_read_page($1,$2) AS result',[filters,report.revision]);
    assertReportTotals(calculateReportTotals(records),report.report.totals);
    assertReportBreakdowns(report.report.totals,report.report.trend,report.report.categories,new Set(report.report.trend.map(row=>row.key)));
    return {totals:report.report.totals,records};
  };
  it('lends cash once, posts the receivable and money legs, then settles with no P&L effect',async()=>{
    const {customer}=await create({name:'Cash lent '+randomUUID()});
    const number=await code(customer.id),before=BigInt(await cashBalance()),operation=randomUUID();
    const input={customerId:customer.id,amountMinor:'25000',accountId:account,date:day};
    const first=await write('LEND',input,operation);
    expect(first.customer.dueMinor).toBe('25000');
    expect(await write('LEND',input,operation)).toEqual(first);
    await expect(write('LEND',{...input,amountMinor:'25001'},operation)).rejects.toThrow(/different details/);
    expect(BigInt(await cashBalance())-before).toBe(-25000n);
    expect(await ledger(number,{to:day})).toMatchObject({debitMinor:'25000',creditMinor:'0',closingMinor:'25000',count:1});
    const moneyCode=await code(account);
    expect((await ledger(number,{to:day})).rows[0]).toMatchObject({debitNumber:'1100',creditNumber:moneyCode});
    expect((await detail(customer.id)).history[0]).toMatchObject({kind:'LOAN',remainingMinor:'25000'});
    await receive(customer.id,'10000');
    expect((await ledger(number,{to:day})).closingMinor).toBe('15000');
    const report=await reportFor(customer.name);
    expect(report.totals).toMatchObject({income_paisa:0,expense_paisa:0,net_profit_paisa:0,loan_lent_paisa:25000,customer_receipts_paisa:10000});
    expect(report.records.reduce((sum,row)=>sum+(postedAccountChange(row)??0),0)).toBe(-15000);
    await receive(customer.id,'15000');
    expect((await ledger(number)).closingMinor).toBe('0');
    expect(BigInt(await cashBalance())).toBe(before);
  });
  it('borrows cash once, posts payable and money legs, and repays without expense',async()=>{
    const {supplier}=await supplierPost('CREATE',{name:'Cash borrowed '+randomUUID()});
    const number=await code(supplier.id),before=BigInt(await cashBalance()),operation=randomUUID();
    const input={supplierId:supplier.id,amountMinor:'40000',accountId:account,date:day};
    const first=await supplierPost('BORROW',input,operation);
    expect(first.supplier.dueMinor).toBe('40000');
    expect(await supplierPost('BORROW',input,operation)).toEqual(first);
    expect(BigInt(await cashBalance())-before).toBe(40000n);
    expect(await ledger(number,{to:day})).toMatchObject({debitMinor:'0',creditMinor:'40000',closingMinor:'-40000',count:1});
    expect((await ledger(number)).rows[0]).toMatchObject({debitNumber:await code(account),creditNumber:'2100'});
    await supplierPost('PAY',{...input,amountMinor:'15000'});
    expect((await ledger(number)).closingMinor).toBe('-25000');
    const report=await reportFor(supplier.name);
    expect(report.totals).toMatchObject({income_paisa:0,expense_paisa:0,net_profit_paisa:0,loan_borrowed_paisa:40000,supplier_payments_paisa:15000});
    expect(report.records.reduce((sum,row)=>sum+(postedAccountChange(row)??0),0)).toBe(25000);
    await supplierPost('PAY',{...input,amountMinor:'25000'});
    expect((await ledger(number)).closingMinor).toBe('0');
    expect(BigInt(await cashBalance())).toBe(before);
  });
  it('cancels original cash lending and borrowing exactly once while preserving distinct repayments',async()=>{
    const {customer}=await create(),{supplier}=await supplierPost('CREATE',{name:'Loan cancellation '+randomUUID()});
    const before=BigInt(await cashBalance()),customerCode=await code(customer.id),supplierCode=await code(supplier.id);
    const lent=await write('LEND',{customerId:customer.id,amountMinor:'10000',accountId:account,date:day});
    await receive(customer.id,'6000');
    const borrowed=await supplierPost('BORROW',{supplierId:supplier.id,amountMinor:'12000',accountId:account,date:day});
    await supplierPost('PAY',{supplierId:supplier.id,amountMinor:'5000',accountId:account,date:day});
    const cancelL={customerId:customer.id,entryId:lent.documentId,reason:'Incorrect lending entry'},operation=randomUUID();
    const cancelled=await write('VOID_DOCUMENT',cancelL,operation);
    expect(await write('VOID_DOCUMENT',cancelL,operation)).toEqual(cancelled);
    expect(cancelled.customer).toMatchObject({dueMinor:'0',advanceMinor:'6000'});
    const cancelledBorrow=await supplierPost('VOID_DOCUMENT',{supplierId:supplier.id,entryId:borrowed.documentId,reason:'Incorrect borrowing entry'});
    expect(cancelledBorrow.supplier).toMatchObject({dueMinor:'0',advanceMinor:'5000'});
    expect((await ledger(customerCode)).closingMinor).toBe('-6000');
    expect((await ledger(supplierCode)).closingMinor).toBe('5000');
    expect(BigInt(await cashBalance())-before).toBe(1000n);
    expect((await reportFor(customer.name)).totals.loan_lent_paisa).toBe(0);
    expect((await reportFor(supplier.name)).totals.loan_borrowed_paisa).toBe(0);
  });
  it('rejects invalid loan amounts, foreign cash accounts, cashiers and old unbalanced cancellation routes',async()=>{
    const {customer}=await create(),before=await cashBalance();
    await identity(other);
    const foreign=await value<string>('SELECT id AS result FROM public.payment_accounts WHERE is_default AND organization_id=public.get_auth_org_id()');
    await identity();
    const input={customerId:customer.id,amountMinor:'1000',accountId:account,date:day};
    await expect(write('LEND',{...input,accountId:foreign})).rejects.toThrow(/active cash\/bank account/);
    await expect(write('LEND',{...input,amountMinor:'0'})).rejects.toThrow(/positive amount/);
    await expect(write('LEND',{...input,date:'2099-01-01'})).rejects.toThrow(/future/);
    await identity(cashier);
    try {await expect(write('LEND',input)).rejects.toThrow();} finally {await identity();}
    expect(await cashBalance()).toBe(before);
    const lent=await write('LEND',input);
    await expect(value('SELECT public.party_write($1,$2,$3,$4) AS result',[shop,randomUUID(),'VOID_DOCUMENT',JSON.stringify({partyId:customer.id,id:lent.documentId,reason:'Wrong path'})])).rejects.toThrow(/Cancel this loan from its account statement/);
    expect((await detail(customer.id)).contact.dueMinor).toBe('1000');
    await write('VOID_DOCUMENT',{customerId:customer.id,entryId:lent.documentId,reason:'Correct cancellation'});
    expect(await cashBalance()).toBe(before);
  });
  it('reconciles the cash and bank control and every individual cash balance', async()=>{
    const total=await value<string>('SELECT coalesce(sum(balance_paisa),0)::text AS result FROM public.payment_accounts WHERE organization_id=$1',[shop]);
    expect((await ledger('1010')).closingMinor).toBe(total);
    const money=(await catalog()).accounts.filter(a=>a.scope==='money');
    for(const a of money) {
      const balance=await value<string>('SELECT balance_paisa::text AS result FROM public.payment_accounts WHERE id=$1',[a.sourceId]);
      expect((await ledger(a.accountNumber)).closingMinor).toBe(balance);
    }
  });
  it('keeps other shops, cashiers and anonymous callers out of private ledgers', async()=>{
    const {customer}=await create();
    await identity(other);
    try {expect((await catalog(customer.id)).accounts).toEqual([]);} finally {await identity();}
    await identity(cashier);
    try {await expect(catalog()).rejects.toThrow(/access required/i);} finally {await identity();}
    expect(await value<boolean>("SELECT has_function_privilege('anon','public.simple_account_ledger(jsonb)','EXECUTE') AS result")).toBe(false);
    await expect(ledger('9999')).rejects.toThrow(/choose an account code/i);
    await expect(ledger('1010',{from:'2026-01-11',to:'2026-01-10'})).rejects.toThrow(/valid ledger period/i);
  });
  it('pages complete history and rejects a stale cursor after a posting', async()=>{
    const {customer}=await create();
    const number=await code(customer.id);
    for(let i=0;i<101;i++)await sale(customer.id,'100');
    const first=await ledger(number);
    expect(first).toMatchObject({count:101,hasMore:true,closingMinor:'10100'});
    expect(first.rows).toHaveLength(100);
    const last=await ledger(number,{after:first.cursor,revision:first.revision});
    expect(last).toMatchObject({count:101,hasMore:false,closingMinor:'10100'});
    expect(last.rows).toHaveLength(1);
    expect(last.rows[0].balanceMinor).toBe('10100');
    await receive(customer.id,'100');
    await expect(ledger(number,{after:first.cursor,revision:first.revision})).rejects.toThrow(/Ledger changed/);
  },60_000);
});

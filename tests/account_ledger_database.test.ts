// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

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

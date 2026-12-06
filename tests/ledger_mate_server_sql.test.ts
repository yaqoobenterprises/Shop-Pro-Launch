// @vitest-environment node
import { afterEach, beforeEach, expect, it } from 'vitest';
import { ledgerMateDatabase, OWNER, CASHIER, OUTSIDER, SHOP, OTHER } from './fixtures/ledgerMateDatabase';
let f: Awaited<ReturnType<typeof ledgerMateDatabase>>;
beforeEach(async () => { f = await ledgerMateDatabase(); });
afterEach(async () => { await f?.close(); });

it('enforces durable concurrency, exact request identity, completion and minute limits', async () => {
  const first = await f.begin(), second = await f.begin();
  expect(first.allowed).toBe(true); expect(second.allowed).toBe(true);
  expect(await f.begin()).toMatchObject({ allowed: false, retryAfterSeconds: 90 });
  expect(await f.begin('chat', first.id)).toEqual(first);
  await f.finish(first.id); await f.finish(second.id);
  expect((await f.begin('chat', first.id)).allowed).toBe(false);
  for (let n = 0; n < 6; n++) { const request = await f.begin(); expect(request.allowed).toBe(true); await f.finish(request.id); }
  expect(await f.begin()).toMatchObject({ allowed: false, retryAfterSeconds: 60 });
  const health = await f.begin('health'); expect(health.allowed).toBe(true);
  await expect(f.snapshot(health.id)).rejects.toThrow(/missing, finished or expired/);
});

it('retains a rolling daily budget after completion and expires abandoned leases', async () => {
  await f.admin(`INSERT INTO private.ledger_mate_requests(id,actor,organization_id,kind,started_at,expires_at,finished)
    SELECT gen_random_uuid(),$1,$2,'chat',now()-interval '2 hours',now()-interval '1 hour',true FROM generate_series(1,119)`, [OWNER, SHOP]);
  const last = await f.begin(); expect(last.allowed).toBe(true); await f.finish(last.id);
  expect(await f.begin()).toMatchObject({ allowed: false, retryAfterSeconds: 86400 });
  await f.admin('DELETE FROM private.ledger_mate_requests');
  const abandoned = await f.begin();
  await f.admin("UPDATE private.ledger_mate_requests SET expires_at=now()-interval '1 second'");
  await expect(f.snapshot(abandoned.id)).rejects.toThrow(/expired/);
  expect((await f.begin()).allowed).toBe(true);
});

it('requires canonical membership, MFA and a current session for every snapshot', async () => {
  const request = await f.begin();
  await f.identity(CASHIER);
  await expect(f.snapshot(request.id)).rejects.toThrow(/missing/);
  await expect(f.begin('chat', request.id)).rejects.toThrow(/identity/);
  await expect(f.db.query('SELECT * FROM private.ledger_mate_requests')).rejects.toThrow(/permission denied/);
  await f.identity(OUTSIDER); await expect(f.snapshot(request.id)).rejects.toThrow(/missing/);
  await f.identity(OWNER, 'aal1'); await expect(f.begin()).rejects.toThrow(/MFA/);
  await f.admin('CREATE OR REPLACE FUNCTION private.current_user_meets_mfa_requirement() RETURNS BOOLEAN LANGUAGE sql AS $$ SELECT true; $$');
  await expect(f.begin()).rejects.toThrow(/MFA/);
  await f.identity(CASHIER, 'aal1'); expect((await f.begin()).allowed).toBe(true);
  await f.identity(); await f.admin('UPDATE organization_members SET is_active=false WHERE user_id=$1', [OWNER]);
  await expect(f.snapshot(request.id)).rejects.toThrow(/Active shop/);
  await f.admin('UPDATE organization_members SET is_active=true WHERE user_id=$1', [OWNER]);
  await f.admin('DELETE FROM auth.sessions WHERE user_id=$1', [OWNER]);
  await expect(f.begin()).rejects.toThrow(/valid session/);
  await f.db.exec('RESET ROLE; SET ROLE anon');
  await expect(f.db.query('SELECT public.ledger_mate_begin(gen_random_uuid(),\'chat\')')).rejects.toThrow(/permission denied/);
});

it('preserves existing chat history and allows a second conversation per shop/user', async () => {
  expect((await f.admin('SELECT count(*)::int n FROM ai_accountant_conversations'))[0].n).toBe(1);
  await f.admin('INSERT INTO ai_accountant_conversations(organization_id,user_id) VALUES($1,$2)', [SHOP, OWNER]);
  expect((await f.admin('SELECT count(*)::int n FROM ai_accountant_conversations'))[0].n).toBe(2);
});

it('derives exact posted totals and bounded details without mixing owner funding, voids or another shop', async () => {
  const account = crypto.randomUUID(), category = crypto.randomUUID(), otherAccount = crypto.randomUUID();
  await f.admin(`INSERT INTO payment_accounts VALUES($1,$2,'Cash','CASH',20001,true),($3,$4,'Other shop','CASH',999,true)`, [account, SHOP, otherAccount, OTHER]);
  await f.admin("INSERT INTO categories VALUES($1,$2,'Printing')", [category, SHOP]);
  for (const [type, amount, status] of [['income',10050,'active'],['expense',3225,'active'],['capital_in',50000,'active'],['withdrawal',1200,'active'],['income',99999,'voided']] as const) {
    await f.admin('INSERT INTO transactions(organization_id,account_id,category_id,type,amount_paisa,business_date,raw_text,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
      [SHOP,account,category,type,amount,'2026-11-19','Printing example',status]);
  }
  await f.admin("INSERT INTO transactions(organization_id,account_id,type,amount_paisa,business_date) VALUES($1,$2,'income',999,'2026-11-19')", [OTHER,otherAccount]);
  const request = await f.begin();
  const result = await f.snapshot(request.id, [{startDate:'2026-11-19',endDate:'2026-11-19'}], [], true, true);
  expect(result.source).toBe('authorized_cashbook_snapshot');
  expect(result.periods[0]).toMatchObject({ income_paisa:'10050',expense_paisa:'3225',net_profit_paisa:'6825',capital_in_paisa:'50000',withdrawal_paisa:'1200',transaction_count:'4',detailsComplete:true });
  expect(result.accounts).toEqual([{name:'Cash',type:'CASH',balance_paisa:'20001'}]);
  const keyword = await f.snapshot(request.id, [], ['print']);
  expect(keyword.periods[0]).toMatchObject({ allTime:true,keywordMatch:true,income_paisa:'10050' });
  const ranking = await f.snapshot(request.id,[{allTime:true,summaryOnly:true}]);
  expect(ranking.periods[0].incomeCategories).toEqual([{name:'Printing',amount_paisa:'10050',entry_count:'1'}]);
  await expect(f.snapshot(request.id, [{startDate:'2025-01-01',endDate:'2026-12-31'}])).rejects.toThrow(/one year/);
  await expect(f.snapshot(request.id, [{allTime:true}])).rejects.toThrow(/service keywords/);
});

it('computes totals over every record while explicitly capping returned detail rows', async () => {
  const account = crypto.randomUUID();
  await f.admin("INSERT INTO payment_accounts VALUES($1,$2,'Cash','CASH',0,true)", [account,SHOP]);
  await f.admin(`INSERT INTO transactions(organization_id,account_id,type,amount_paisa,business_date)
    SELECT $1,$2,'income',9007199254740991,'2026-11-19' FROM generate_series(1,1001)`, [SHOP,account]);
  const request = await f.begin();
  const result = await f.snapshot(request.id,[{startDate:'2026-11-19',endDate:'2026-11-19'}],[],false,true);
  expect(result.periods[0].income_paisa).toBe((9007199254740991n*1001n).toString());
  expect(result.periods[0].transaction_count).toBe('1001');
  expect(result.periods[0].details).toHaveLength(50); expect(result.periods[0].detailsComplete).toBe(false);
});

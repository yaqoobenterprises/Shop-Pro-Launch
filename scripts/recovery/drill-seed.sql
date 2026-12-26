-- Synthetic books for the restore test of a local v2 database. Never run on a hosted project.
-- Everything goes through the app's own functions, as a signed-in owner.
\set ON_ERROR_STOP on
begin;
insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000000d1', 'drill@example.test');
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000d1', true),
  set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000d1","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select public.create_organization('Restore test shop', 'Test owner') as org \gset
select id as cash from public.accounts where org_id = :'org' and role = 'cash' \gset
select id as sales from public.accounts where org_id = :'org' and code = 4010 \gset
select id as rent from public.accounts where org_id = :'org' and code = 5020 \gset
select count(public.post_entry(:'org', jsonb_build_object('id', gen_random_uuid(), 'kind', 'sale', 'date', '2026-01-15', 'memo', 'Sale ' || n,
  'input', jsonb_build_object('amount', 10000 + n, 'income_account_id', :'sales', 'money_account_id', :'cash')))) as sales_posted from generate_series(1, 25) n;
select count(public.post_entry(:'org', jsonb_build_object('id', gen_random_uuid(), 'kind', 'expense', 'date', '2026-01-20',
  'input', jsonb_build_object('amount', 50000, 'expense_account_id', :'rent', 'money_account_id', :'cash')))) as expenses_posted;
commit;

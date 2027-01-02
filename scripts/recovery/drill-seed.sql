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
-- Enough stock and credit for the noted positions (private.positions and private.sold_positions), with a
-- return and an old cost changed.
select gen_random_uuid() as item, gen_random_uuid() as customer, gen_random_uuid() as bought, gen_random_uuid() as sold \gset
select public.save_item(:'org', jsonb_build_object('id', :'item', 'name', 'Rice', 'income_account_id', :'sales')) \g /dev/null
select public.save_person(:'org', jsonb_build_object('id', :'customer', 'name', 'Drill customer', 'kind', 'customer')) \g /dev/null
select public.post_entry(:'org', jsonb_build_object('id', :'bought', 'kind', 'purchase', 'date', '2026-01-02', 'input', jsonb_build_object(
  'money_account_id', :'cash', 'items', jsonb_build_array(jsonb_build_object('item_id', :'item', 'qty', 1000, 'unit_cost', 1000))))) \g /dev/null
select public.post_entry(:'org', jsonb_build_object('id', :'sold', 'kind', 'sale', 'date', '2026-01-03', 'input', jsonb_build_object(
  'person_id', :'customer', 'items', jsonb_build_array(jsonb_build_object('item_id', :'item', 'qty', 5, 'unit_price', 1500))))) \g /dev/null
select count(public.post_entry(:'org', jsonb_build_object('id', gen_random_uuid(), 'kind', 'sale', 'date', '2026-02-01', 'input',
  case when n % 2 = 0 then jsonb_build_object('person_id', :'customer') else jsonb_build_object('money_account_id', :'cash') end
  || jsonb_build_object('items', jsonb_build_array(jsonb_build_object('item_id', :'item', 'qty', 1, 'unit_price', 1500 + n)))))) as item_sales from generate_series(1, 260) n;
select public.post_entry(:'org', jsonb_build_object('id', gen_random_uuid(), 'kind', 'sale_return', 'date', '2026-02-02', 'input', jsonb_build_object(
  'sale_id', :'sold', 'person_id', :'customer', 'items', jsonb_build_array(jsonb_build_object('item_id', :'item', 'qty', 2, 'unit_price', 1500))))) \g /dev/null
select public.update_entry(:'org', jsonb_build_object('id', :'bought', 'op_id', gen_random_uuid(), 'version', 1, 'date', '2026-01-02', 'memo', '', 'input', jsonb_build_object(
  'money_account_id', :'cash', 'items', jsonb_build_array(jsonb_build_object('item_id', :'item', 'qty', 1000, 'unit_cost', 1001))))) \g /dev/null
commit;
do $$ begin
  if not exists (select 1 from private.positions) or not exists (select 1 from private.sold_positions) then
    raise exception 'The made-up books left no noted positions, so restoring them would not be tested';
  end if;
end $$;

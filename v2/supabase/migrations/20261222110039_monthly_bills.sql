-- Monthly bills: rent, electricity, internet and the like. A bill is only a reminder; it never posts by
-- itself. Recording it posts an ordinary expense whose input names the bill and the month
-- (bill_id, bill_month), so the app knows which months are done. Additive: a new table, its save
-- function, and pull_changes with a bills array. No existing row changes.

create table public.bills (
  id uuid primary key,                         -- made by the client, so a bill saved offline keeps its id
  org_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  expense_account_id uuid not null,
  person_id uuid,                              -- a supplier to owe it to; null = paid straight away
  amount bigint check (amount between 1 and 99999999999),          -- null: the amount changes every month
  due_day smallint not null check (due_day between 1 and 28),
  starts_on date not null check (extract(day from starts_on) = 1),  -- the first month it is due
  next_amount bigint check (next_amount between 1 and 99999999999), -- a known change, like rent going up
  next_from date check (next_from is null or extract(day from next_from) = 1),
  note text check (char_length(note) <= 200),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1,
  unique (org_id, id),
  foreign key (org_id, expense_account_id) references public.accounts (org_id, id),
  foreign key (org_id, person_id) references public.people (org_id, id),
  check ((next_amount is null) = (next_from is null)),
  check (next_amount is null or amount is not null),
  check (next_from is null or next_from > starts_on)
);
create unique index bills_name_uq on public.bills (org_id, lower(name)) where archived_at is null;

create trigger bills_version before update on public.bills for each row execute function private.bump_version();
create trigger bills_sync after insert or update on public.bills for each row execute function private.log_change();

alter table public.bills enable row level security;
create policy member_read on public.bills for select to authenticated using (org_id in (select private.my_orgs()));
create policy mfa_required on public.bills as restrictive for all to authenticated using ((select private.mfa_ok()));
revoke all on public.bills from public, anon, authenticated;
grant select on public.bills to authenticated;

create function private.month_start(j jsonb, key text) returns date
language plpgsql immutable set search_path = '' as $$
declare d date;
begin
  if coalesce(j ->> key, '') !~ '^\d{4}-\d{2}-01$' then perform private.fail('month', 'Choose a month'); end if;
  d := (j ->> key)::date;
  if d < date '2000-01-01' or d > date '2099-12-01' then perform private.fail('month', 'Choose a month'); end if;
  return d;
exception when datetime_field_overflow or invalid_datetime_format then perform private.fail('month', 'Choose a month');
end $$;

create function public.save_bill(p_org uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare old public.bills; v public.bills; j jsonb; result jsonb; op uuid; h text := md5(p::text);
begin
  perform private.begin_write(p_org); op := private.j_uuid(p, 'op_id');
  if op is not null then result := private.replay(p_org, op, 'save_bill', h); if result is not null then return result; end if; end if;
  select * into old from public.bills where org_id = p_org and id = private.j_uuid(p, 'id');
  j := coalesce(to_jsonb(old), '{}') || p;
  v.id := private.j_uuid(p, 'id'); if v.id is null then perform private.fail('invalid', 'Choose a bill ID'); end if;
  v.name := private.text_field(j, 'name', 60, true);
  v.note := nullif(private.text_field(j, 'note', 200), '');
  v.expense_account_id := private.j_uuid(j, 'expense_account_id');
  perform private.account_of(p_org, v.expense_account_id, 'expense', true);
  v.person_id := private.j_uuid(j, 'person_id');
  if v.person_id is not null then perform private.person_of(p_org, v.person_id, 'supplier'); end if;
  perform private.check_archived(p_org, jsonb_build_object('expense_account_id', v.expense_account_id, 'person_id', v.person_id),
    coalesce(jsonb_build_object('expense_account_id', old.expense_account_id, 'person_id', old.person_id), '{}'));
  v.amount := case when j -> 'amount' is null or j -> 'amount' = 'null'::jsonb then null
    else private.j_int(j, 'amount', 1, 99999999999, 'Enter an amount') end;
  if jsonb_typeof(j -> 'due_day') is distinct from 'number' or (j ->> 'due_day')::numeric not between 1 and 28 or trunc((j ->> 'due_day')::numeric) <> (j ->> 'due_day')::numeric
    then perform private.fail('due_day', 'Choose a day from 1 to 28'); end if;
  v.due_day := (j ->> 'due_day')::smallint;
  v.starts_on := private.month_start(j, 'starts_on');
  if j -> 'next_from' is null or j -> 'next_from' = 'null'::jsonb then v.next_from := null; v.next_amount := null;
  else
    v.next_from := private.month_start(j, 'next_from');
    if v.amount is null then perform private.fail('amount', 'Only a fixed amount can change on a date'); end if;
    if v.next_from <= v.starts_on then perform private.fail('next_from', 'The new amount starts after the first month'); end if;
    v.next_amount := private.j_int(j, 'next_amount', 1, 99999999999, 'Enter the new amount');
  end if;
  v.archived_at := private.archive_time(p, old.archived_at);
  if v.archived_at is null and exists (select 1 from public.bills where org_id = p_org and archived_at is null and lower(name) = lower(v.name) and id <> v.id)
    then perform private.fail('name_taken', 'A bill called ' || v.name || ' already exists'); end if;
  if old.id is null then
    insert into public.bills (id, org_id, name, expense_account_id, person_id, amount, due_day, starts_on, next_amount, next_from, note, archived_at)
    values (v.id, p_org, v.name, v.expense_account_id, v.person_id, v.amount, v.due_day, v.starts_on, v.next_amount, v.next_from, v.note, v.archived_at) returning * into v;
  elsif (old.name, old.expense_account_id, old.person_id, old.amount, old.due_day, old.starts_on, old.next_amount, old.next_from, old.note, old.archived_at)
    is distinct from (v.name, v.expense_account_id, v.person_id, v.amount, v.due_day, v.starts_on, v.next_amount, v.next_from, v.note, v.archived_at) then
    update public.bills set name = v.name, expense_account_id = v.expense_account_id, person_id = v.person_id, amount = v.amount, due_day = v.due_day,
      starts_on = v.starts_on, next_amount = v.next_amount, next_from = v.next_from, note = v.note, archived_at = v.archived_at
    where org_id = p_org and id = v.id returning * into v;
  else v := old; end if;
  result := to_jsonb(v); if op is not null then return private.remember(p_org, op, 'save_bill', h, result); end if; return result;
end $$;

-- The same feed as before, with the bills that changed.
create or replace function public.pull_changes(p_org uuid, p_after bigint, p_limit integer default 500) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare cursor bigint; lim integer := least(1000, greatest(1, coalesce(p_limit,500))); result jsonb;
begin
  perform private.require_member(p_org);
  if p_after is null or p_after < 0 then perform private.fail('invalid', 'Choose a valid sync position'); end if;
  select coalesce(max(seq), p_after) into cursor from (select seq from public.sync_changes where org_id = p_org and seq > p_after order by seq limit lim) page;
  with changed as (select distinct table_name, row_id from public.sync_changes where org_id = p_org and seq > p_after and seq <= cursor)
  select jsonb_build_object(
    'cursor', cursor, 'more', exists (select 1 from public.sync_changes where org_id = p_org and seq > cursor),
    'organization', (select to_jsonb(o) from public.organizations o where id = p_org),
    'accounts', coalesce((select jsonb_agg(to_jsonb(a) order by a.id) from public.accounts a join changed c on c.table_name = 'accounts' and c.row_id = a.id where a.org_id = p_org),'[]'),
    'people', coalesce((select jsonb_agg(to_jsonb(p) order by p.id) from public.people p join changed c on c.table_name = 'people' and c.row_id = p.id where p.org_id = p_org),'[]'),
    'items', coalesce((select jsonb_agg(to_jsonb(i) order by i.id) from public.items i join changed c on c.table_name = 'items' and c.row_id = i.id where i.org_id = p_org),'[]'),
    'bills', coalesce((select jsonb_agg(to_jsonb(b) order by b.id) from public.bills b join changed c on c.table_name = 'bills' and c.row_id = b.id where b.org_id = p_org),'[]'),
    'entries', coalesce((select jsonb_agg(private.entry_json(e.id) order by e.date, e.no) from public.entries e join changed c on c.table_name = 'entries' and c.row_id = e.id where e.org_id = p_org),'[]')
  ) into result;
  return result;
end $$;

revoke execute on function public.save_bill(uuid,jsonb) from public, anon;
grant execute on function public.save_bill(uuid,jsonb) to authenticated;
revoke execute on function private.month_start(jsonb,text) from public, anon, authenticated;

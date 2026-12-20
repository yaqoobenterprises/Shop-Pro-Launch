-- Task 01: tenant-scoped validation, arithmetic, derivation support and replay.
-- Profiles are user-scoped rather than organization-scoped, but require the same MFA gate.
create policy mfa_required on public.profiles as restrictive for all to authenticated
  using ((select private.mfa_ok()));

-- The core trigger's CASE resolves both record fields; organizations has no org_id.
-- Replace the function additively while leaving the core migration untouched.
create or replace function private.log_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare org uuid;
begin
  if tg_table_name = 'organizations' then org := new.id; else org := new.org_id; end if;
  insert into public.sync_changes (org_id, table_name, row_id, version)
  values (org, tg_table_name, new.id, new.version);
  return null;
end $$;

create function private.fail(code text, msg text) returns void
language plpgsql set search_path = '' as $$
begin raise exception using message = msg, hint = code, errcode = 'P0001'; end $$;

create function private.require_member(org uuid) returns void
language plpgsql stable set search_path = '' as $$
begin
  if auth.uid() is null then perform private.fail('auth', 'Sign in first'); end if;
  if not exists (select 1 from public.members where org_id = org and user_id = auth.uid() and active)
    then perform private.fail('forbidden', 'No access to this business'); end if;
  if not private.mfa_ok() then perform private.fail('mfa', 'Verify your sign-in code'); end if;
end $$;

create function private.begin_write(org uuid) returns void
language plpgsql set search_path = '' as $$
begin
  perform private.require_member(org);
  perform 1 from private.counters where org_id = org for update;
end $$;

create function private.next_no(org uuid) returns bigint
language sql set search_path = '' as $$
  update private.counters set next_entry_no = next_entry_no + 1 where org_id = org returning next_entry_no - 1
$$;

create function private.today(org uuid) returns date
language sql stable set search_path = '' as $$
  select (now() at time zone timezone)::date from public.organizations where id = org
$$;

create function private.check_date(org uuid, d date) returns void
language plpgsql stable set search_path = '' as $$
declare locked date;
begin
  if d is null then perform private.fail('date', 'Choose a date'); end if;
  if d > private.today(org) then perform private.fail('date_future', 'Dates can''t be in the future'); end if;
  if d < date '2000-01-01' then perform private.fail('date', 'Choose a date after 2000'); end if;
  select lock_date into locked from public.organizations where id = org;
  if d <= locked then perform private.fail('date_locked', 'Books are closed through ' || to_char(locked, 'DD Mon YYYY')); end if;
end $$;

create function private.j_uuid(j jsonb, key text) returns uuid
language plpgsql immutable set search_path = '' as $$
begin
  return nullif(j ->> key, '')::uuid;
exception when invalid_text_representation then perform private.fail('invalid', 'Choose a valid record');
end $$;

create function private.j_int(j jsonb, key text, min bigint, max bigint, msg text) returns bigint
language plpgsql immutable set search_path = '' as $$
declare n numeric;
begin
  if jsonb_typeof(j -> key) is distinct from 'number' then perform private.fail('amount', msg); end if;
  n := (j ->> key)::numeric;
  if trunc(n) <> n or n < min or n > max then perform private.fail('amount', msg); end if;
  return n::bigint;
end $$;

create function private.j_qty(j jsonb, key text, signed boolean) returns numeric
language plpgsql immutable set search_path = '' as $$
declare n numeric;
begin
  if jsonb_typeof(j -> key) is distinct from 'number' then perform private.fail('qty', 'Enter a quantity'); end if;
  n := (j ->> key)::numeric;
  if n = 0 or abs(n) > 9999999.999 or trunc(n, 3) <> n or (not signed and n < 0)
    then perform private.fail('qty', 'Enter a quantity'); end if;
  return n;
end $$;

create function private.rs(paisa numeric) returns text
language sql immutable set search_path = '' as $$ select 'Rs ' || to_char(paisa / 100.0, 'FM999,999,999,990.00') $$;

create function private.role_acct(org uuid, role public.account_role) returns uuid
language plpgsql stable set search_path = '' as $$
declare a uuid;
begin
  select id into a from public.accounts where org_id = org and accounts.role = role_acct.role;
  if a is null then perform private.fail('setup', 'Set up the business accounts first'); end if;
  return a;
end $$;

create function private.money_acct(org uuid, id uuid) returns uuid
language plpgsql stable set search_path = '' as $$
begin
  if not exists (select 1 from public.accounts a where a.org_id = org and a.id = money_acct.id and a.role in ('cash', 'bank'))
    then perform private.fail('money_account', 'Choose cash or a bank account'); end if;
  return id;
end $$;

create function private.person_of(org uuid, id uuid, kind public.person_kind) returns uuid
language plpgsql stable set search_path = '' as $$
begin
  if not exists (select 1 from public.people p where p.org_id = org and p.id = person_of.id and p.kind = person_of.kind)
    then perform private.fail('person', 'Choose a ' || kind::text); end if;
  return id;
end $$;

create function private.item_of(org uuid, id uuid) returns public.items
language plpgsql stable set search_path = '' as $$
declare i public.items;
begin
  select * into i from public.items where org_id = org and items.id = item_of.id;
  if i.id is null then perform private.fail('item', 'Choose an item'); end if;
  return i;
end $$;

create function private.bal(org uuid, account uuid, person uuid, d date, n bigint, entry uuid) returns numeric
language sql stable set search_path = '' as $$
  select coalesce(sum(debit::numeric - credit), 0) from public.entry_lines
  where org_id = org and account_id = account and (person is null or person_id = person)
    and ((date, entry_no) < (d, n) or entry_id = entry)
$$;

create function private.item_state(org uuid, item uuid, d date, n bigint, entry uuid,
  out qty numeric, out value numeric, out last_cost numeric) returns record
language sql stable set search_path = '' as $$
  with lines as (
    select l.* from public.entry_lines l join public.accounts a on a.id = l.account_id and a.org_id = l.org_id
    where l.org_id = org and a.role = 'inventory' and l.item_id = item
      and ((l.date, l.entry_no) < (d, n) or l.entry_id = entry)
  ) select coalesce(sum(qty), 0), coalesce(sum(debit::numeric - credit), 0),
    (select debit::numeric / qty from lines where qty > 0 and debit > 0 order by date desc, entry_no desc, id desc limit 1)
    from lines
$$;

create function private.unit_cost(org uuid, item uuid, d date, n bigint, entry uuid) returns numeric
language sql stable set search_path = '' as $$
  select case when qty > 0 then value / qty else coalesce(last_cost, 0) end from private.item_state(org, item, d, n, entry)
$$;

create function private.issue_cost(e public.entries, item uuid, q numeric) returns bigint
language sql stable set search_path = '' as $$
  select greatest(0, case when s.qty > 0 and q >= s.qty then s.value + round((q - s.qty) * u.cost)
    else round(q * u.cost) end)::bigint
  from private.item_state(e.org_id, item, e.date, e.no, e.id) s
  cross join lateral (select case when s.qty > 0 then s.value / s.qty else coalesce(s.last_cost, 0) end cost) u
$$;

create function private.put(e public.entries, account uuid, person uuid, item uuid, q numeric, dr bigint, cr bigint) returns void
language plpgsql set search_path = '' as $$
begin
  if dr = 0 and cr = 0 and (item is null or q = 0) then return; end if;
  if dr < 0 or cr < 0 or dr > 99999999999 or cr > 99999999999 then perform private.fail('amount', 'Enter an amount'); end if;
  insert into public.entry_lines (org_id, entry_id, entry_no, date, account_id, person_id, item_id, qty, debit, credit)
  values (e.org_id, e.id, e.no, e.date, account, person, item, q, dr, cr);
end $$;

create function private.lines_hash(entry uuid) returns text
language sql stable set search_path = '' as $$
  select md5(coalesce(jsonb_agg(jsonb_build_array(account_id, person_id, item_id, qty, debit, credit)
    order by account_id, person_id, item_id, qty, debit, credit)::text, '[]')) from public.entry_lines where entry_id = entry
$$;

create function private.entry_json(entry uuid) returns jsonb
language sql stable set search_path = '' as $$
  select to_jsonb(e) || jsonb_build_object('lines', coalesce((select jsonb_agg(to_jsonb(l) order by l.id)
    from public.entry_lines l where l.entry_id = e.id), '[]'::jsonb)) from public.entries e where e.id = entry
$$;

create function private.replay(org uuid, key uuid, fn text, hash text) returns jsonb
language plpgsql stable set search_path = '' as $$
declare r private.requests;
begin
  if key is null then perform private.fail('invalid', 'Choose a request ID'); end if;
  select * into r from private.requests where org_id = org and requests.key = replay.key;
  if found then
    if r.fn <> fn or r.request_hash <> hash then perform private.fail('idempotency', 'This request was already used'); end if;
    return r.result;
  end if;
  return null;
end $$;

create function private.remember(org uuid, key uuid, fn text, hash text, result jsonb) returns jsonb
language plpgsql set search_path = '' as $$
begin
  insert into private.requests (org_id, key, fn, request_hash, result) values (org, key, fn, hash, result);
  return result;
end $$;

-- Reference extraction includes journal people as well as quick-entry people.
create function private.refs(j jsonb, suffix text) returns uuid[]
language plpgsql immutable set search_path = '' as $$
declare result uuid[] := '{}'; k text; v jsonb; id uuid;
begin
  if jsonb_typeof(j) = 'object' then
    for k, v in select * from jsonb_each(j) loop
      if right(k, length(suffix)) = suffix and jsonb_typeof(v) = 'string' then
        id := private.j_uuid(j, k); if id is not null then result := array_append(result, id); end if;
      elsif jsonb_typeof(v) in ('object', 'array') then result := result || private.refs(v, suffix); end if;
    end loop;
  elsif jsonb_typeof(j) = 'array' then
    for v in select * from jsonb_array_elements(j) loop result := result || private.refs(v, suffix); end loop;
  end if;
  return array(select distinct x from unnest(result) x);
end $$;

create function private.check_archived(org uuid, j jsonb, old_input jsonb default '{}') returns void
language plpgsql stable set search_path = '' as $$
declare r record;
begin
  for r in
    select a.id, a.name from public.accounts a where a.org_id = org and a.archived_at is not null
      and (a.id = any(private.refs(j, 'account_id')) or a.id in (select income_account_id from public.items where org_id = org and id = any(private.refs(j, 'item_id'))))
      and not (a.id = any(private.refs(old_input, 'account_id')) or a.id in (select income_account_id from public.items where org_id = org and id = any(private.refs(old_input, 'item_id'))))
    union all select id, name from public.people where org_id = org and archived_at is not null
      and id = any(private.refs(j, 'person_id')) and not id = any(private.refs(old_input, 'person_id'))
    union all select id, name from public.items where org_id = org and archived_at is not null
      and id = any(private.refs(j, 'item_id')) and not id = any(private.refs(old_input, 'item_id'))
  loop perform private.fail('archived', r.name || ' is archived'); end loop;
end $$;

create function private.check_person_refs(org uuid, j jsonb) returns void
language plpgsql stable set search_path = '' as $$
begin
  if exists (select 1 from unnest(private.refs(j, 'person_id')) r(ref_id)
    where not exists (select 1 from public.people p where p.org_id = org and p.id = r.ref_id))
    then perform private.fail('person', 'Choose a person'); end if;
end $$;

create function private.account_of(org uuid, id uuid, expected public.account_type default null, ordinary boolean default false) returns public.accounts
language plpgsql stable set search_path = '' as $$
declare a public.accounts;
begin
  select * into a from public.accounts where org_id = org and accounts.id = account_of.id;
  if a.id is null or (expected is not null and a.type <> expected) or (ordinary and a.role is not null)
    then perform private.fail('account', 'Choose an account'); end if;
  return a;
end $$;

create function private.control_person(org uuid, a public.accounts, person uuid) returns void
language plpgsql stable set search_path = '' as $$
begin
  if a.control is not null then perform private.person_of(org, person, a.control);
  elsif person is not null then perform private.fail('person', 'Choose an account for this person'); end if;
end $$;

revoke execute on all functions in schema private from public, anon, authenticated;
-- Existing RLS policies still need these two core helpers.
grant execute on function private.my_orgs(), private.mfa_ok() to authenticated;

-- Task 01b: cached dependency references and corrected RPC/report contracts.
alter table public.entries add column person_ids uuid[] not null default '{}';
update public.entries set person_ids = private.refs(input, 'person_id');
create index entries_person_ids_idx on public.entries using gin (person_ids) where deleted_at is null;


create or replace function private.rebuild(org uuid, from_date date, from_no bigint, persons uuid[], items uuid[], edited uuid) returns void
language plpgsql set search_path = '' as $$
declare e record;
begin
  for e in select id from public.entries where org_id = org and deleted_at is null and kind <> 'close'
    and (date, no) >= (from_date, from_no)
    and (person_ids && persons or item_ids && items or id = edited)
    order by date, no
  loop perform private.derive(e.id, e.id is distinct from edited); end loop;
end $$;

create or replace function public.post_entry(p_org uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
<<posting>>
declare id uuid; result jsonb; h text := md5(p::text); k public.entry_kind; d date; i jsonb; n bigint; new_person_ids uuid[];
begin
  perform private.begin_write(p_org);
  id := private.j_uuid(p, 'id'); result := private.replay(p_org, id, 'post_entry', h); if result is not null then return result; end if;
  if not coalesce(p ->> 'kind', '') = any(enum_range(null::public.entry_kind)::text[]) or p ->> 'kind' = 'close' then perform private.fail('kind', 'Choose an entry type'); end if;
  if exists (select 1 from public.entries e where e.id = posting.id and e.org_id <> p_org) then perform private.fail('duplicate_id', 'Try again'); end if;
  k := (p ->> 'kind')::public.entry_kind; d := private.input_date(p); perform private.check_date(p_org, d);
  if char_length(coalesce(p ->> 'memo', '')) > 200 then perform private.fail('memo', 'Keep the note within 200 characters'); end if;
  if char_length(p ->> 'device_id') > 64 then perform private.fail('invalid', 'Keep the device name within 64 characters'); end if;
  i := coalesce(p -> 'input', '{}'); perform private.check_archived(p_org, i); perform private.check_person_refs(p_org, i); n := private.next_no(p_org); new_person_ids := private.refs(i, 'person_id');
  begin
  insert into public.entries (id, org_id, no, date, kind, memo, input, person_id, person_ids, item_ids, device_id)
  values (id, p_org, n, d, k, coalesce(p ->> 'memo', ''), i, private.j_uuid(i, 'person_id'), new_person_ids, private.refs(i, 'item_id'), p ->> 'device_id');
  exception when unique_violation then
    if exists (select 1 from public.entries e where e.id = posting.id) then perform private.fail('duplicate_id', 'Try again'); end if;
    raise;
  end;
  perform private.rebuild(p_org, d, n, new_person_ids, private.refs(i, 'item_id'), id);
  perform private.check_people(p_org, new_person_ids);
  return private.remember(p_org, id, 'post_entry', h, private.entry_json(id));
end $$;

create or replace function public.update_entry(p_org uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e public.entries; op uuid; h text := md5(p::text); result jsonb; d date; i jsonb; persons uuid[]; items uuid[]; new_person_ids uuid[];
begin
  perform private.begin_write(p_org); op := private.j_uuid(p, 'op_id');
  result := private.replay(p_org, op, 'update_entry', h); if result is not null then return result; end if;
  select * into e from public.entries where org_id = p_org and entries.id = private.j_uuid(p, 'id');
  if e.id is null or e.deleted_at is not null then perform private.fail('not_found', 'This entry no longer exists'); end if;
  if e.kind = 'close' then perform private.fail('locked', 'Reopen the books to change a closing entry'); end if;
  if private.j_int(p, 'version', 1, 2147483647, 'Choose an entry version') <> e.version then perform private.fail('conflict', 'Changed on another device'); end if;
  if p ? 'kind' and p ->> 'kind' <> e.kind::text then perform private.fail('kind', 'The entry type cannot change'); end if;
  d := private.input_date(p); perform private.check_date(p_org, e.date); perform private.check_date(p_org, d);
  if char_length(coalesce(p ->> 'memo', '')) > 200 then perform private.fail('memo', 'Keep the note within 200 characters'); end if;
  i := coalesce(p -> 'input', '{}'); perform private.check_archived(p_org, i, e.input); perform private.check_person_refs(p_org, i);
  new_person_ids := private.refs(i, 'person_id');
  persons := new_person_ids || e.person_ids; items := private.refs(i, 'item_id') || e.item_ids;
  update public.entries set date = d, memo = coalesce(p ->> 'memo', ''), input = i, person_id = private.j_uuid(i, 'person_id'), person_ids = new_person_ids, item_ids = private.refs(i, 'item_id') where entries.id = e.id;
  -- Old lines must disappear before any entry in the new chronological chain is derived.
  delete from public.entry_lines where entry_id = e.id;
  perform private.rebuild(p_org, least(d, e.date), e.no, persons, items, e.id);
  perform private.check_people(p_org, persons);
  return private.remember(p_org, op, 'update_entry', h, private.entry_json(e.id));
end $$;

create or replace function public.delete_entry(p_org uuid, p_id uuid, p_version integer, p_op_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e public.entries; h text := md5(jsonb_build_array(p_id, p_version)::text); result jsonb;
begin
  perform private.begin_write(p_org); result := private.replay(p_org, p_op_id, 'delete_entry', h); if result is not null then return result; end if;
  select * into e from public.entries where org_id = p_org and id = p_id;
  if e.id is null or e.deleted_at is not null then perform private.fail('not_found', 'This entry no longer exists'); end if;
  if e.kind = 'close' then perform private.fail('locked', 'Reopen the books to change a closing entry'); end if;
  if p_version is distinct from e.version then perform private.fail('conflict', 'Changed on another device'); end if;
  perform private.check_date(p_org, e.date);
  update public.entries set deleted_at = now() where id = e.id;
  delete from public.entry_lines where entry_id = e.id;
  perform private.rebuild(p_org, e.date, e.no, e.person_ids, e.item_ids, e.id);
  perform private.check_people(p_org, e.person_ids);
  return private.remember(p_org, p_op_id, 'delete_entry', h, private.entry_json(e.id));
end $$;

create or replace function public.restore_entry(p_org uuid, p_id uuid, p_op_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e public.entries; h text := md5(p_id::text); result jsonb;
begin
  perform private.begin_write(p_org); result := private.replay(p_org, p_op_id, 'restore_entry', h); if result is not null then return result; end if;
  select * into e from public.entries where org_id = p_org and id = p_id;
  if e.id is null or e.deleted_at is null then perform private.fail('not_found', 'This deleted entry no longer exists'); end if;
  if e.kind = 'close' then perform private.fail('locked', 'Reopen the books to change a closing entry'); end if;
  perform private.check_date(p_org, e.date);
  update public.entries set deleted_at = null where id = e.id;
  perform private.rebuild(p_org, e.date, e.no, e.person_ids, e.item_ids, e.id);
  perform private.check_people(p_org, e.person_ids);
  return private.remember(p_org, p_op_id, 'restore_entry', h, private.entry_json(e.id));
end $$;

create or replace function public.save_person(p_org uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare old public.people; v public.people; j jsonb; result jsonb; op uuid; h text := md5(p::text);
begin
  perform private.begin_write(p_org); op := private.j_uuid(p, 'op_id');
  if op is not null then result := private.replay(p_org, op, 'save_person', h); if result is not null then return result; end if; end if;
  select * into old from public.people where org_id = p_org and id = private.j_uuid(p, 'id');
  j := coalesce(to_jsonb(old), '{}') || p;
  v.id := private.j_uuid(p, 'id'); if v.id is null then perform private.fail('invalid', 'Choose a person ID'); end if;
  v.name := private.text_field(j, 'name', 60, true);
  if not coalesce(j ->> 'kind', '') = any(enum_range(null::public.person_kind)::text[]) then perform private.fail('person', 'Choose a person type'); end if;
  v.kind := (j ->> 'kind')::public.person_kind;
  if old.id is not null and old.kind <> v.kind and (exists (select 1 from public.entry_lines where org_id = p_org and person_id = v.id)
    or exists (select 1 from public.entries where org_id = p_org and deleted_at is null and person_ids @> array[v.id]))
    then perform private.fail('person', 'This person already has entries'); end if;
  if exists (select 1 from public.people where org_id = p_org and kind = v.kind and lower(name) = lower(v.name) and id <> v.id)
    then perform private.fail('name_taken', 'A ' || v.kind::text || ' called ' || v.name || ' already exists'); end if;
  v.phone := private.text_field(j, 'phone', 30); v.note := private.text_field(j, 'note', 200); v.photo_path := private.text_field(j, 'photo_path', 300);
  v.archived_at := private.archive_time(p, old.archived_at);
  if v.archived_at is not null and exists (select 1 from public.entry_lines l join public.accounts a on a.id = l.account_id
    where l.org_id = p_org and l.person_id = v.id and a.control is not null group by l.account_id having sum(l.debit::numeric - l.credit) <> 0)
    then perform private.fail('has_balance', 'Settle ' || v.name || '''s balance before archiving'); end if;
  if old.id is null then
    insert into public.people (id, org_id, name, kind, phone, note, photo_path, archived_at)
    values (v.id, p_org, v.name, v.kind, v.phone, v.note, v.photo_path, v.archived_at) returning * into v;
  elsif (old.name, old.kind, old.phone, old.note, old.photo_path, old.archived_at) is distinct from (v.name, v.kind, v.phone, v.note, v.photo_path, v.archived_at) then
    update public.people set name = v.name, kind = v.kind, phone = v.phone, note = v.note, photo_path = v.photo_path, archived_at = v.archived_at where id = v.id and org_id = p_org returning * into v;
  else v := old; end if;
  result := to_jsonb(v); if op is not null then return private.remember(p_org, op, 'save_person', h, result); end if; return result;
end $$;

drop function public.account_balances(uuid,date);

create function public.account_balances(p_org uuid, p_to date)
returns table(account_id uuid, code integer, name text, type public.account_type, role public.account_role, debit bigint, credit bigint, balance bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_member(p_org);
  return query select a.id, a.code, a.name, a.type, a.role, coalesce(sum(l.debit),0)::bigint, coalesce(sum(l.credit),0)::bigint,
    coalesce(sum(case when a.normal = 'dr' then l.debit::numeric - l.credit else l.credit::numeric - l.debit end),0)::bigint
    from public.accounts a left join public.entry_lines l on l.org_id = a.org_id and l.account_id = a.id and l.date <= p_to
    where a.org_id = p_org group by a.id order by a.code;
end $$;

revoke execute on function public.account_balances(uuid,date) from public, anon;
grant execute on function public.account_balances(uuid,date) to authenticated;

drop function public.person_balances(uuid,date);

create function public.person_balances(p_org uuid, p_to date)
returns table(person_id uuid, account_id uuid, balance bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_member(p_org);
  return query select l.person_id, l.account_id,
    sum(case when a.normal = 'dr' then l.debit::numeric - l.credit else l.credit::numeric - l.debit end)::bigint
    from public.entry_lines l join public.accounts a on a.id = l.account_id and a.org_id = l.org_id
    where l.org_id = p_org and l.date <= p_to and l.person_id is not null and a.control is not null
    group by l.person_id, l.account_id having sum(l.debit::numeric - l.credit) <> 0 order by l.person_id, l.account_id;
end $$;

revoke execute on function public.person_balances(uuid,date) from public, anon;
grant execute on function public.person_balances(uuid,date) to authenticated;

drop function public.profit_and_loss(uuid,date,date);

create function public.profit_and_loss(p_org uuid, p_from date, p_to date)
returns table(account_id uuid, code integer, name text, type public.account_type, role public.account_role, amount bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_member(p_org);
  return query select a.id, a.code, a.name, a.type, a.role,
    coalesce(sum(case when a.normal = 'dr' then l.debit::numeric - l.credit else l.credit::numeric - l.debit end),0)::bigint
    from public.accounts a left join (
      select el.* from public.entry_lines el join public.entries e on e.id = el.entry_id and e.org_id = el.org_id
      where e.kind <> 'close' and el.date between p_from and p_to
    ) l on l.account_id = a.id and l.org_id = a.org_id
    where a.org_id = p_org and a.type in ('income', 'expense') group by a.id order by a.code;
end $$;

revoke execute on function public.profit_and_loss(uuid,date,date) from public, anon;
grant execute on function public.profit_and_loss(uuid,date,date) to authenticated;

drop function public.ledger(uuid,uuid,uuid,date,date);

create function public.ledger(p_org uuid, p_account uuid, p_person uuid, p_from date, p_to date)
returns table(entry_id uuid, date date, entry_no bigint, memo text, debit bigint, credit bigint, balance bigint)
language plpgsql stable security definer set search_path = '' as $$
declare direction integer := 1;
begin
  perform private.require_member(p_org);
  if p_account is not null then
    select case when a.normal = 'dr' then 1 else -1 end into direction from public.accounts a where a.org_id = p_org and a.id = p_account;
    if not found then perform private.fail('account', 'Choose an account'); end if;
  elsif p_person is null then perform private.fail('person', 'Choose a person'); end if;
  if p_person is not null and not exists (select 1 from public.people where org_id = p_org and id = p_person) then perform private.fail('person', 'Choose a person'); end if;
  return query with movements as (
    select l.* from public.entry_lines l join public.accounts a on a.id = l.account_id and a.org_id = l.org_id
    where l.org_id = p_org and l.date <= p_to and (p_account is null or l.account_id = p_account)
      and (p_person is null or l.person_id = p_person) and (p_account is not null or a.control is not null)
  ), opening as (
    select coalesce(sum(m.debit::numeric - m.credit),0) * direction b from movements m where m.date < p_from
  ), rows as (
    select null::uuid eid, p_from d, null::bigint n, 'Opening balance'::text note,
      greatest(b * direction,0) dr, greatest(-b * direction,0) cr, b balance, 0::bigint line_order from opening
    union all select m.entry_id, m.date, m.entry_no, e.memo, m.debit::numeric, m.credit::numeric,
      o.b + sum((m.debit::numeric - m.credit) * direction) over (order by m.date, m.entry_no, m.id), m.id
      from movements m join public.entries e on e.id = m.entry_id cross join opening o where m.date >= p_from
  ) select r.eid, r.d, r.n, r.note, r.dr::bigint, r.cr::bigint, r.balance::bigint from rows r order by r.d, r.n nulls first, r.line_order;
end $$;

revoke execute on function public.ledger(uuid,uuid,uuid,date,date) from public, anon;
grant execute on function public.ledger(uuid,uuid,uuid,date,date) to authenticated;

drop function public.ageing(uuid,public.account_role,date);

create function public.ageing(p_org uuid, p_role public.account_role, p_to date)
returns table(person_id uuid, total bigint, d0_30 bigint, d31_60 bigint, d61_90 bigint, d90_plus bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_member(p_org);
  if p_role is null or p_role not in ('receivable', 'payable') then perform private.fail('account', 'Choose receivables or payables'); end if;
  return query with movements as (
    select l.person_id, l.entry_id, l.date, l.entry_no,
      sum(case when a.normal = 'dr' then l.debit::numeric - l.credit else l.credit::numeric - l.debit end) v
    from public.entry_lines l join public.accounts a on a.id = l.account_id and a.org_id = l.org_id
    where l.org_id = p_org and a.role = p_role and l.date <= p_to group by l.person_id, l.entry_id, l.date, l.entry_no
  ), totals as (select m.person_id, sum(v) due from movements m group by m.person_id), charges as (
    select m.*, t.due, coalesce(sum(m.v) over (partition by m.person_id order by m.date desc, m.entry_no desc rows between unbounded preceding and 1 preceding),0) newer
    from movements m join totals t on t.person_id = m.person_id where m.v > 0
  ), outstanding as (
    select c.person_id, p_to - c.date age, greatest(0, least(c.v, c.due - c.newer)) v from charges c
  ) select o.person_id, sum(o.v)::bigint, coalesce(sum(o.v) filter (where age <= 30),0)::bigint, coalesce(sum(o.v) filter (where age between 31 and 60),0)::bigint,
    coalesce(sum(o.v) filter (where age between 61 and 90),0)::bigint, coalesce(sum(o.v) filter (where age > 90),0)::bigint
    from outstanding o group by o.person_id having sum(o.v) <> 0 order by o.person_id;
end $$;

revoke execute on function public.ageing(uuid,public.account_role,date) from public, anon;
grant execute on function public.ageing(uuid,public.account_role,date) to authenticated;

drop function public.stock_on_hand(uuid,date);

create function public.stock_on_hand(p_org uuid, p_to date)
returns table(item_id uuid, qty numeric, value bigint, unit_cost numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_member(p_org);
  return query select i.id, s.qty, s.value::bigint, case when s.qty > 0 then s.value / s.qty else coalesce(s.last_cost,0) end
    from public.items i cross join lateral private.item_state(p_org, i.id, p_to, 9223372036854775807, null) s
    where i.org_id = p_org order by i.name, i.id;
end $$;

revoke execute on function public.stock_on_hand(uuid,date) from public, anon;
grant execute on function public.stock_on_hand(uuid,date) to authenticated;

drop function public.stock_card(uuid,uuid,date,date);

create function public.stock_card(p_org uuid, p_item uuid, p_from date, p_to date)
returns table(entry_id uuid, date date, entry_no bigint, memo text, qty numeric, value bigint, running_qty numeric, running_value bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_member(p_org); perform private.item_of(p_org, p_item);
  return query with movements as (
    select l.* from public.entry_lines l join public.accounts a on a.id = l.account_id and a.org_id = l.org_id
    where l.org_id = p_org and l.item_id = p_item and a.role = 'inventory' and l.date <= p_to
  ), opening as (select coalesce(sum(m.qty),0) q, coalesce(sum(m.debit::numeric - m.credit),0) v from movements m where m.date < p_from), rows as (
    select null::uuid eid, p_from d, null::bigint n, 'Opening balance'::text note, o.q, o.v, o.q running_q, o.v running_v, 0::bigint line_order from opening o
    union all select m.entry_id, m.date, m.entry_no, e.memo, m.qty, m.debit::numeric - m.credit,
      o.q + sum(m.qty) over (order by m.date, m.entry_no, m.id),
      o.v + sum(m.debit::numeric - m.credit) over (order by m.date, m.entry_no, m.id), m.id
      from movements m join public.entries e on e.id = m.entry_id cross join opening o where m.date >= p_from
  ) select r.eid, r.d, r.n, r.note, r.q, r.v::bigint, r.running_q, r.running_v::bigint from rows r order by r.d, r.n nulls first, r.line_order;
end $$;

revoke execute on function public.stock_card(uuid,uuid,date,date) from public, anon;
grant execute on function public.stock_card(uuid,uuid,date,date) to authenticated;

revoke execute on function private.rebuild(uuid,date,bigint,uuid[],uuid[],uuid) from public, anon, authenticated;

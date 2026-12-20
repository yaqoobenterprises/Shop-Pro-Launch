-- Task 01: exact, tenant-scoped read models and sequence-based sync.
create function public.account_balances(p_org uuid, p_to date)
returns table(account_id uuid, code integer, name text, type public.account_type, role public.account_role, debit numeric, credit numeric, balance numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_member(p_org);
  return query select a.id, a.code, a.name, a.type, a.role, coalesce(sum(l.debit),0), coalesce(sum(l.credit),0),
    coalesce(sum(case when a.normal = 'dr' then l.debit::numeric - l.credit else l.credit::numeric - l.debit end),0)
    from public.accounts a left join public.entry_lines l on l.org_id = a.org_id and l.account_id = a.id and l.date <= p_to
    where a.org_id = p_org group by a.id order by a.code;
end $$;

create function public.person_balances(p_org uuid, p_to date)
returns table(person_id uuid, account_id uuid, balance numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_member(p_org);
  return query select l.person_id, l.account_id,
    sum(case when a.normal = 'dr' then l.debit::numeric - l.credit else l.credit::numeric - l.debit end)
    from public.entry_lines l join public.accounts a on a.id = l.account_id and a.org_id = l.org_id
    where l.org_id = p_org and l.date <= p_to and l.person_id is not null and a.control is not null
    group by l.person_id, l.account_id having sum(l.debit::numeric - l.credit) <> 0 order by l.person_id, l.account_id;
end $$;

create function public.profit_and_loss(p_org uuid, p_from date, p_to date)
returns table(account_id uuid, code integer, name text, type public.account_type, role public.account_role, amount numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_member(p_org);
  return query select a.id, a.code, a.name, a.type, a.role,
    coalesce(sum(case when a.normal = 'dr' then l.debit::numeric - l.credit else l.credit::numeric - l.debit end),0)
    from public.accounts a left join (
      select el.* from public.entry_lines el join public.entries e on e.id = el.entry_id and e.org_id = el.org_id
      where e.kind <> 'close' and el.date between p_from and p_to
    ) l on l.account_id = a.id and l.org_id = a.org_id
    where a.org_id = p_org and a.type in ('income', 'expense') group by a.id order by a.code;
end $$;

create function public.ledger(p_org uuid, p_account uuid, p_person uuid, p_from date, p_to date)
returns table(entry_id uuid, date date, entry_no bigint, memo text, debit numeric, credit numeric, balance numeric)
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
  ) select r.eid, r.d, r.n, r.note, r.dr, r.cr, r.balance from rows r order by r.d, r.n nulls first, r.line_order;
end $$;

create function public.ageing(p_org uuid, p_role public.account_role, p_to date)
returns table(person_id uuid, total numeric, d0_30 numeric, d31_60 numeric, d61_90 numeric, d90_plus numeric)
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
  ) select o.person_id, sum(o.v), coalesce(sum(o.v) filter (where age <= 30),0), coalesce(sum(o.v) filter (where age between 31 and 60),0),
    coalesce(sum(o.v) filter (where age between 61 and 90),0), coalesce(sum(o.v) filter (where age > 90),0)
    from outstanding o group by o.person_id having sum(o.v) <> 0 order by o.person_id;
end $$;

create function public.stock_on_hand(p_org uuid, p_to date)
returns table(item_id uuid, qty numeric, value numeric, unit_cost numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_member(p_org);
  return query select i.id, s.qty, s.value, case when s.qty > 0 then s.value / s.qty else coalesce(s.last_cost,0) end
    from public.items i cross join lateral private.item_state(p_org, i.id, p_to, 9223372036854775807, null) s
    where i.org_id = p_org order by i.name, i.id;
end $$;

create function public.stock_card(p_org uuid, p_item uuid, p_from date, p_to date)
returns table(entry_id uuid, date date, entry_no bigint, memo text, qty numeric, value numeric, running_qty numeric, running_value numeric)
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
  ) select r.eid, r.d, r.n, r.note, r.q, r.v, r.running_q, r.running_v from rows r order by r.d, r.n nulls first, r.line_order;
end $$;

create function public.pull_changes(p_org uuid, p_after bigint, p_limit integer default 500) returns jsonb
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
    'entries', coalesce((select jsonb_agg(private.entry_json(e.id) order by e.date, e.no) from public.entries e join changed c on c.table_name = 'entries' and c.row_id = e.id where e.org_id = p_org),'[]')
  ) into result;
  return result;
end $$;

revoke execute on function public.account_balances(uuid,date), public.person_balances(uuid,date), public.profit_and_loss(uuid,date,date),
  public.ledger(uuid,uuid,uuid,date,date), public.ageing(uuid,public.account_role,date), public.stock_on_hand(uuid,date),
  public.stock_card(uuid,uuid,date,date), public.pull_changes(uuid,bigint,integer) from public, anon;
grant execute on function public.account_balances(uuid,date), public.person_balances(uuid,date), public.profit_and_loss(uuid,date,date),
  public.ledger(uuid,uuid,uuid,date,date), public.ageing(uuid,public.account_role,date), public.stock_on_hand(uuid,date),
  public.stock_card(uuid,uuid,date,date), public.pull_changes(uuid,bigint,integer) to authenticated;

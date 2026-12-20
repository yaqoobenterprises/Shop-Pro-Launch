-- Task 01: deterministic entry derivation and transactional posting RPCs.
create function private.derive(entry_id uuid, touch boolean) returns void
language plpgsql set search_path = '' as $$
declare
  e public.entries; i jsonb; row jsonb; it public.items; a public.accounts;
  old_hash text; total bigint := 0; amount bigint; value bigint; split bigint;
  person uuid; money uuid; other uuid; q numeric; side text; dr bigint; cr bigint;
begin
  select * into e from public.entries where id = entry_id;
  if e.kind = 'close' then return; end if;
  i := e.input; old_hash := private.lines_hash(e.id);
  delete from public.entry_lines where entry_lines.entry_id = e.id;
  if jsonb_typeof(i) is distinct from 'object' then perform private.fail('invalid', 'Check the entry details'); end if;
  person := private.j_uuid(i, 'person_id'); money := private.j_uuid(i, 'money_account_id');
  if money is not null then perform private.money_acct(e.org_id, money); end if;
  if e.kind in ('sale', 'purchase') then
    if i ? 'items' then
      if jsonb_typeof(i -> 'items') is distinct from 'array' then perform private.fail('item', 'Choose an item'); end if;
      for row in select * from jsonb_array_elements(i -> 'items') loop
        it := private.item_of(e.org_id, private.j_uuid(row, 'item_id'));
        q := private.j_qty(row, 'qty', false);
        value := round(q * private.j_int(row, case when e.kind = 'sale' then 'unit_price' else 'unit_cost' end, 0, 99999999999, 'Enter an amount'));
        total := total + value;
        if total > 99999999999 then perform private.fail('amount', 'Enter an amount'); end if;
        if e.kind = 'sale' then
          perform private.account_of(e.org_id, it.income_account_id, 'income');
          perform private.put(e, it.income_account_id, null, null, null, 0, value);
          value := private.issue_cost(e, it.id, q);
          perform private.put(e, private.role_acct(e.org_id, 'cogs'), null, null, null, value, 0);
          perform private.put(e, private.role_acct(e.org_id, 'inventory'), null, it.id, -q, 0, value);
        else
          perform private.put(e, private.role_acct(e.org_id, 'inventory'), null, it.id, q, value, 0);
        end if;
      end loop;
    end if;
    if e.kind = 'purchase' and (not i ? 'items' or jsonb_array_length(i -> 'items') = 0) then perform private.fail('item', 'Choose an item'); end if;
    if e.kind = 'sale' and i ? 'amount' then
      amount := private.j_int(i, 'amount', 1, 99999999999, 'Enter an amount');
      a := private.account_of(e.org_id, private.j_uuid(i, 'income_account_id'), 'income');
      perform private.put(e, a.id, null, null, null, 0, amount); total := total + amount;
    end if;
    if (e.kind = 'sale' and total <= 0) or total > 99999999999 then perform private.fail('amount', 'Enter an amount'); end if;
    if person is not null then perform private.person_of(e.org_id, person, case when e.kind = 'sale' then 'customer'::public.person_kind else 'supplier'::public.person_kind end); end if;
  elsif e.kind = 'stock_adjust' or (e.kind = 'opening' and i ? 'item_id') then
    it := private.item_of(e.org_id, private.j_uuid(i, 'item_id'));
    q := private.j_qty(i, 'qty', e.kind = 'stock_adjust');
    if q > 0 then
      if i ? 'unit_cost' and i -> 'unit_cost' <> 'null'::jsonb then value := round(q * private.j_int(i, 'unit_cost', 0, 99999999999, 'Enter an amount'));
      elsif e.kind = 'opening' then perform private.fail('amount', 'Enter an amount');
      else value := round(q * private.unit_cost(e.org_id, it.id, e.date, e.no, e.id)); end if;
      perform private.put(e, private.role_acct(e.org_id, 'inventory'), null, it.id, q, value, 0);
      perform private.put(e, private.role_acct(e.org_id, case when e.kind = 'opening' then 'capital'::public.account_role else 'cogs'::public.account_role end), null, null, null, 0, value);
    else
      value := private.issue_cost(e, it.id, -q);
      perform private.put(e, private.role_acct(e.org_id, 'cogs'), null, null, null, value, 0);
      perform private.put(e, private.role_acct(e.org_id, 'inventory'), null, it.id, q, 0, value);
    end if;
    total := value;
  elsif e.kind = 'journal' then
    if jsonb_typeof(i -> 'lines') is distinct from 'array' then perform private.fail('invalid', 'Enter 2 to 60 lines'); end if;
    if jsonb_array_length(i -> 'lines') not between 2 and 60 then perform private.fail('invalid', 'Enter 2 to 60 lines'); end if;
    for row in select * from jsonb_array_elements(i -> 'lines') loop
      a := private.account_of(e.org_id, private.j_uuid(row, 'account_id'));
      if a.role = 'inventory' then perform private.fail('account', 'Use a stock adjustment for inventory'); end if;
      person := private.j_uuid(row, 'person_id'); perform private.control_person(e.org_id, a, person);
      dr := private.j_int(row, 'debit', 0, 99999999999, 'Enter an amount');
      cr := private.j_int(row, 'credit', 0, 99999999999, 'Enter an amount');
      if (dr > 0) = (cr > 0) then perform private.fail('amount', 'Enter one amount on each line'); end if;
      perform private.put(e, a.id, person, null, null, dr, cr); total := total + dr;
    end loop;
    select sum(debit::numeric - credit) into value from public.entry_lines where entry_lines.entry_id = e.id;
    if value <> 0 then perform private.fail('unbalanced', 'Debits and credits differ by ' || private.rs(abs(value))); end if;
  else
    total := private.j_int(i, 'amount', 1, 99999999999, 'Enter an amount');
    case e.kind
      when 'expense' then
        a := private.account_of(e.org_id, private.j_uuid(i, 'expense_account_id'), 'expense', true);
        perform private.put(e, a.id, null, null, null, total, 0);
        if person is not null then perform private.person_of(e.org_id, person, 'supplier'); end if;
      when 'receive' then
        perform private.person_of(e.org_id, person, 'customer'); perform private.money_acct(e.org_id, money);
        split := least(total, greatest(0, private.bal(e.org_id, private.role_acct(e.org_id, 'receivable'), person, e.date, e.no, e.id)));
        perform private.put(e, money, null, null, null, total, 0);
        perform private.put(e, private.role_acct(e.org_id, 'receivable'), person, null, null, 0, split);
        perform private.put(e, private.role_acct(e.org_id, 'customer_advance'), person, null, null, 0, total - split);
      when 'pay' then
        perform private.person_of(e.org_id, person, 'supplier'); perform private.money_acct(e.org_id, money);
        split := least(total, greatest(0, -private.bal(e.org_id, private.role_acct(e.org_id, 'payable'), person, e.date, e.no, e.id)));
        perform private.put(e, private.role_acct(e.org_id, 'payable'), person, null, null, split, 0);
        perform private.put(e, private.role_acct(e.org_id, 'supplier_advance'), person, null, null, total - split, 0);
        perform private.put(e, money, null, null, null, 0, total);
      when 'transfer' then
        money := private.money_acct(e.org_id, private.j_uuid(i, 'from_account_id'));
        other := private.money_acct(e.org_id, private.j_uuid(i, 'to_account_id'));
        if money = other then perform private.fail('money_account', 'Choose two different accounts'); end if;
        perform private.put(e, other, null, null, null, total, 0); perform private.put(e, money, null, null, null, 0, total);
      when 'owner_in', 'owner_out', 'loan_in', 'loan_out' then
        perform private.money_acct(e.org_id, money);
        if e.kind in ('loan_in', 'loan_out') then
          perform private.person_of(e.org_id, person, 'lender'); other := private.role_acct(e.org_id, 'loan');
        else person := null; other := private.role_acct(e.org_id, case when e.kind = 'owner_in' then 'capital'::public.account_role else 'drawings'::public.account_role end); end if;
        if e.kind in ('owner_in', 'loan_in') then
          perform private.put(e, money, null, null, null, total, 0); perform private.put(e, other, person, null, null, 0, total);
        else
          perform private.put(e, other, person, null, null, total, 0); perform private.put(e, money, null, null, null, 0, total);
        end if;
      when 'opening' then
        a := private.account_of(e.org_id, private.j_uuid(i, 'account_id'));
        if a.type in ('income', 'expense') or a.role in ('capital', 'profit', 'inventory', 'cogs') then
          perform private.fail('account', 'Opening balances are for assets, liabilities and equity'); end if;
        perform private.control_person(e.org_id, a, person);
        side := coalesce(i ->> 'side', a.normal);
        if side not in ('dr', 'cr') then perform private.fail('invalid', 'Choose debit or credit'); end if;
        dr := case when side = 'dr' then total else 0 end; cr := total - dr;
        perform private.put(e, a.id, person, null, null, dr, cr);
        perform private.put(e, private.role_acct(e.org_id, 'capital'), null, null, null, cr, dr);
      else perform private.fail('kind', 'Choose an entry type');
    end case;
  end if;

  if e.kind = 'sale' then
    if money is not null then perform private.put(e, money, null, null, null, total, 0);
    else
      if person is null then perform private.fail('person', 'Choose a customer for a credit sale'); end if;
      perform private.person_of(e.org_id, person, 'customer');
      split := least(total, greatest(0, -private.bal(e.org_id, private.role_acct(e.org_id, 'customer_advance'), person, e.date, e.no, e.id)));
      perform private.put(e, private.role_acct(e.org_id, 'customer_advance'), person, null, null, split, 0);
      perform private.put(e, private.role_acct(e.org_id, 'receivable'), person, null, null, total - split, 0);
    end if;
  elsif e.kind in ('purchase', 'expense') then
    if money is not null then perform private.put(e, money, null, null, null, 0, total);
    else
      perform private.person_of(e.org_id, person, 'supplier');
      split := least(total, greatest(0, private.bal(e.org_id, private.role_acct(e.org_id, 'supplier_advance'), person, e.date, e.no, e.id)));
      perform private.put(e, private.role_acct(e.org_id, 'supplier_advance'), person, null, null, 0, split);
      perform private.put(e, private.role_acct(e.org_id, 'payable'), person, null, null, 0, total - split);
    end if;
  end if;
  if total <> e.amount or (touch and old_hash <> private.lines_hash(e.id)) then
    update public.entries set amount = total where id = e.id;
  end if;
end $$;

create function private.rebuild(org uuid, from_date date, from_no bigint, persons uuid[], items uuid[], edited uuid) returns void
language plpgsql set search_path = '' as $$
declare e record;
begin
  for e in select id from public.entries where org_id = org and deleted_at is null and kind <> 'close'
    and (date, no) >= (from_date, from_no)
    and (person_id = any(persons) or private.refs(input, 'person_id') && persons or item_ids && items or id = edited)
    order by date, no
  loop perform private.derive(e.id, e.id is distinct from edited); end loop;
end $$;

create function private.check_people(org uuid, persons uuid[]) returns void
language plpgsql stable set search_path = '' as $$
declare r record;
begin
  select x.*, p.name person_name, a.name account_name into r from (
    select l.person_id, l.account_id, l.date, l.entry_no,
      sum(sum(case when a.normal = 'dr' then l.debit::numeric - l.credit else l.credit::numeric - l.debit end))
      over (partition by l.account_id, l.person_id order by l.date, l.entry_no) balance
    from public.entry_lines l join public.accounts a on a.id = l.account_id and a.org_id = l.org_id
    where l.org_id = org and l.person_id = any(persons) and a.control is not null
    group by l.person_id, l.account_id, l.date, l.entry_no
  ) x join public.people p on p.id = x.person_id join public.accounts a on a.id = x.account_id
    where x.balance < 0 order by x.date, x.entry_no, x.account_id limit 1;
  if found then perform private.fail('below_zero', r.person_name || '''s ' || lower(r.account_name) || ' would go below zero on ' || to_char(r.date, 'DD Mon YYYY')); end if;
end $$;

create function private.input_date(p jsonb) returns date
language plpgsql immutable set search_path = '' as $$
begin return (p ->> 'date')::date;
exception when invalid_datetime_format or datetime_field_overflow then perform private.fail('date', 'Choose a date'); end $$;

create function public.post_entry(p_org uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare id uuid; result jsonb; h text := md5(p::text); k public.entry_kind; d date; i jsonb; n bigint;
begin
  perform private.begin_write(p_org);
  id := private.j_uuid(p, 'id'); result := private.replay(p_org, id, 'post_entry', h); if result is not null then return result; end if;
  if not coalesce(p ->> 'kind', '') = any(enum_range(null::public.entry_kind)::text[]) or p ->> 'kind' = 'close' then perform private.fail('kind', 'Choose an entry type'); end if;
  k := (p ->> 'kind')::public.entry_kind; d := private.input_date(p); perform private.check_date(p_org, d);
  if char_length(coalesce(p ->> 'memo', '')) > 200 then perform private.fail('memo', 'Keep the note within 200 characters'); end if;
  if char_length(p ->> 'device_id') > 64 then perform private.fail('invalid', 'Keep the device name within 64 characters'); end if;
  i := coalesce(p -> 'input', '{}'); perform private.check_archived(p_org, i); perform private.check_person_refs(p_org, i); n := private.next_no(p_org);
  insert into public.entries (id, org_id, no, date, kind, memo, input, person_id, item_ids, device_id)
  values (id, p_org, n, d, k, coalesce(p ->> 'memo', ''), i, private.j_uuid(i, 'person_id'), private.refs(i, 'item_id'), p ->> 'device_id');
  perform private.rebuild(p_org, d, n, private.refs(i, 'person_id'), private.refs(i, 'item_id'), id);
  perform private.check_people(p_org, private.refs(i, 'person_id'));
  return private.remember(p_org, id, 'post_entry', h, private.entry_json(id));
end $$;

create function public.update_entry(p_org uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e public.entries; op uuid; h text := md5(p::text); result jsonb; d date; i jsonb; persons uuid[]; items uuid[];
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
  persons := private.refs(i, 'person_id') || private.refs(e.input, 'person_id'); items := private.refs(i, 'item_id') || e.item_ids;
  update public.entries set date = d, memo = coalesce(p ->> 'memo', ''), input = i, person_id = private.j_uuid(i, 'person_id'), item_ids = private.refs(i, 'item_id') where entries.id = e.id;
  -- Old lines must disappear before any entry in the new chronological chain is derived.
  delete from public.entry_lines where entry_id = e.id;
  perform private.rebuild(p_org, least(d, e.date), e.no, persons, items, e.id);
  perform private.check_people(p_org, persons);
  return private.remember(p_org, op, 'update_entry', h, private.entry_json(e.id));
end $$;

create function public.delete_entry(p_org uuid, p_id uuid, p_version integer, p_op_id uuid) returns jsonb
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
  perform private.rebuild(p_org, e.date, e.no, private.refs(e.input, 'person_id'), e.item_ids, e.id);
  perform private.check_people(p_org, private.refs(e.input, 'person_id'));
  return private.remember(p_org, p_op_id, 'delete_entry', h, private.entry_json(e.id));
end $$;

create function public.restore_entry(p_org uuid, p_id uuid, p_op_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e public.entries; h text := md5(p_id::text); result jsonb;
begin
  perform private.begin_write(p_org); result := private.replay(p_org, p_op_id, 'restore_entry', h); if result is not null then return result; end if;
  select * into e from public.entries where org_id = p_org and id = p_id;
  if e.id is null or e.deleted_at is null then perform private.fail('not_found', 'This deleted entry no longer exists'); end if;
  if e.kind = 'close' then perform private.fail('locked', 'Reopen the books to change a closing entry'); end if;
  perform private.check_date(p_org, e.date);
  update public.entries set deleted_at = null where id = e.id;
  perform private.rebuild(p_org, e.date, e.no, private.refs(e.input, 'person_id'), e.item_ids, e.id);
  perform private.check_people(p_org, private.refs(e.input, 'person_id'));
  return private.remember(p_org, p_op_id, 'restore_entry', h, private.entry_json(e.id));
end $$;

create function public.close_books(p_org uuid, p_through date, p_op_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e public.entries; r record; net numeric := 0; remaining numeric; chunk bigint;
  result jsonb; h text := md5(coalesce(p_through::text, 'null'));
begin
  perform private.begin_write(p_org); result := private.replay(p_org, p_op_id, 'close_books', h); if result is not null then return result; end if;
  perform private.check_date(p_org, p_through);
  insert into public.entries (id, org_id, no, date, kind) values (gen_random_uuid(), p_org, private.next_no(p_org), p_through, 'close') returning * into e;
  for r in select a.id, sum(l.debit::numeric - l.credit) balance from public.accounts a
    join public.entry_lines l on l.account_id = a.id and l.org_id = a.org_id
    where a.org_id = p_org and a.type in ('income', 'expense') and l.date <= p_through group by a.id
  loop
    -- Accumulated account balances can exceed a single line's limit.
    remaining := abs(r.balance);
    while remaining > 0 loop
      chunk := least(remaining, 99999999999)::bigint;
      perform private.put(e, r.id, null, null, null, case when r.balance < 0 then chunk else 0 end, case when r.balance > 0 then chunk else 0 end);
      remaining := remaining - chunk;
    end loop;
    net := net - r.balance;
  end loop;
  if abs(net) > 9223372036854775807 then perform private.fail('amount', 'The closing total is too large'); end if;
  remaining := abs(net);
  while remaining > 0 loop
    chunk := least(remaining, 99999999999)::bigint;
    perform private.put(e, private.role_acct(p_org, 'profit'), null, null, null, case when net < 0 then chunk else 0 end, case when net > 0 then chunk else 0 end);
    remaining := remaining - chunk;
  end loop;
  update public.entries set amount = abs(net)::bigint where id = e.id;
  insert into public.closings (org_id, through, entry_id) values (p_org, p_through, e.id);
  update public.organizations set lock_date = p_through where id = p_org;
  return private.remember(p_org, p_op_id, 'close_books', h, private.entry_json(e.id));
end $$;

create function public.reopen_books(p_org uuid, p_op_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.closings; result jsonb;
begin
  perform private.begin_write(p_org); result := private.replay(p_org, p_op_id, 'reopen_books', 'reopen'); if result is not null then return result; end if;
  select * into c from public.closings where org_id = p_org order by through desc limit 1;
  if c.id is null then perform private.fail('not_closed', 'Books are not closed'); end if;
  update public.entries set deleted_at = now() where id = c.entry_id;
  delete from public.entry_lines where entry_id = c.entry_id;
  delete from public.closings where id = c.id;
  update public.organizations set lock_date = (select max(through) from public.closings where org_id = p_org) where id = p_org;
  return private.remember(p_org, p_op_id, 'reopen_books', 'reopen', private.entry_json(c.entry_id));
end $$;

revoke execute on function public.post_entry(uuid,jsonb), public.update_entry(uuid,jsonb), public.delete_entry(uuid,uuid,integer,uuid),
  public.restore_entry(uuid,uuid,uuid), public.close_books(uuid,date,uuid), public.reopen_books(uuid,uuid) from public, anon;
grant execute on function public.post_entry(uuid,jsonb), public.update_entry(uuid,jsonb), public.delete_entry(uuid,uuid,integer,uuid),
  public.restore_entry(uuid,uuid,uuid), public.close_books(uuid,date,uuid), public.reopen_books(uuid,uuid) to authenticated;

revoke execute on function private.derive(uuid,boolean), private.rebuild(uuid,date,bigint,uuid[],uuid[],uuid),
  private.check_people(uuid,uuid[]), private.input_date(jsonb) from public, anon, authenticated;

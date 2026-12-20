-- Task 01: master data is writable only through authenticated RPCs.
create function private.require_auth() returns void
language plpgsql stable set search_path = '' as $$
begin
  if auth.uid() is null then perform private.fail('auth', 'Sign in first'); end if;
  if not private.mfa_ok() then perform private.fail('mfa', 'Verify your sign-in code'); end if;
end $$;

create function private.text_field(p jsonb, key text, max_length integer, required boolean default false) returns text
language plpgsql immutable set search_path = '' as $$
declare v text := btrim(p ->> key);
begin
  if (required and coalesce(length(v), 0) = 0) or length(v) > max_length then
    perform private.fail('invalid', 'Check the ' || replace(key, '_', ' ')); end if;
  return v;
end $$;

create function private.archive_time(p jsonb, old_time timestamptz) returns timestamptz
language plpgsql stable set search_path = '' as $$
begin
  if p ? 'archived' then return case when p -> 'archived' = 'true'::jsonb then coalesce(old_time, now()) else null end; end if;
  if p ? 'archived_at' then return case when nullif(p ->> 'archived_at', '') is not null then coalesce(old_time, now()) else null end; end if;
  return old_time;
end $$;

create function public.create_organization(p_name text, p_owner_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare org uuid; r record;
begin
  perform private.require_auth();
  perform private.text_field(jsonb_build_object('name', p_name), 'name', 80, true);
  perform private.text_field(jsonb_build_object('name', p_owner_name), 'name', 60, true);
  insert into public.organizations (name) values (btrim(p_name)) returning id into org;
  insert into private.counters (org_id) values (org);
  insert into public.members (org_id, user_id, role) values (org, auth.uid(), 'owner');
  perform private.begin_write(org);
  insert into public.profiles (user_id, name) values (auth.uid(), btrim(p_owner_name)) on conflict (user_id) do nothing;
  for r in select * from (values
    (1000, 'Cash in hand', 'asset', 'cash', null, true),
    (1100, 'Receivables', 'asset', 'receivable', 'customer', true),
    (1150, 'Supplier advances', 'asset', 'supplier_advance', 'supplier', true),
    (1200, 'Inventory', 'asset', 'inventory', null, true),
    (2100, 'Payables', 'liability', 'payable', 'supplier', true),
    (2150, 'Customer advances', 'liability', 'customer_advance', 'customer', true),
    (2200, 'Loans', 'liability', 'loan', 'lender', true),
    (3000, 'Owner''s capital', 'equity', 'capital', null, true),
    (3100, 'Owner''s drawings', 'equity', 'drawings', null, true),
    (3200, 'Profit account', 'equity', 'profit', null, true),
    (5000, 'Cost of goods sold', 'expense', 'cogs', null, true),
    (1010, 'Bank account', 'asset', 'bank', null, false),
    (4010, 'Sales', 'income', null, null, false),
    (4020, 'Service income', 'income', null, null, false),
    (4900, 'Other income', 'income', null, null, false),
    (5010, 'Purchases', 'expense', null, null, false),
    (5020, 'Rent', 'expense', null, null, false),
    (5030, 'Salaries & wages', 'expense', null, null, false),
    (5040, 'Electricity & utilities', 'expense', null, null, false),
    (5050, 'Transport', 'expense', null, null, false),
    (5060, 'Repairs & maintenance', 'expense', null, null, false),
    (5900, 'Other expenses', 'expense', null, null, false)
  ) chart(code, name, type, role, control, system)
  loop
    insert into public.accounts (org_id, code, name, type, normal, role, control, is_system)
    values (org, r.code, r.name, r.type::public.account_type,
      case when r.type in ('asset', 'expense') or r.role = 'drawings' then 'dr' else 'cr' end,
      r.role::public.account_role, r.control::public.person_kind, r.system);
  end loop;
  return org;
end $$;

create function public.save_person(p_org uuid, p jsonb) returns jsonb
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
  if old.id is not null and old.kind <> v.kind and exists (select 1 from public.entry_lines where org_id = p_org and person_id = v.id)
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

create function public.save_account(p_org uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare old public.accounts; v public.accounts; j jsonb; lo integer; hi integer; result jsonb; op uuid; h text := md5(p::text);
begin
  perform private.begin_write(p_org); op := private.j_uuid(p, 'op_id');
  if op is not null then result := private.replay(p_org, op, 'save_account', h); if result is not null then return result; end if; end if;
  select * into old from public.accounts where org_id = p_org and id = private.j_uuid(p, 'id');
  j := coalesce(to_jsonb(old), '{}') || p;
  v.id := private.j_uuid(p, 'id'); if v.id is null then perform private.fail('invalid', 'Choose an account ID'); end if;
  v.name := private.text_field(j, 'name', 60, true); v.archived_at := private.archive_time(p, old.archived_at);
  if exists (select 1 from public.accounts where org_id = p_org and lower(name) = lower(v.name) and id <> v.id)
    then perform private.fail('name_taken', 'An account called ' || v.name || ' already exists'); end if;
  if old.id is null then
    if p -> 'bank' = 'true'::jsonb then v.type := 'asset'; v.role := 'bank'; lo := 1001; hi := 1099;
    else
      if not coalesce(p ->> 'type', '') = any(enum_range(null::public.account_type)::text[]) then perform private.fail('account', 'Choose an account type'); end if;
      v.type := (p ->> 'type')::public.account_type;
      lo := case v.type when 'asset' then 1200 when 'liability' then 2000 when 'equity' then 3000 when 'income' then 4000 else 5000 end;
      hi := case v.type when 'asset' then 1999 when 'liability' then 2999 when 'equity' then 3999 when 'income' then 4999 else 5999 end;
    end if;
    select s into v.code from generate_series(lo, hi) s where not exists (select 1 from public.accounts where org_id = p_org and code = s) order by s limit 1;
    if v.code is null then perform private.fail('codes_full', 'There are no account numbers left'); end if;
    v.normal := case when v.type in ('asset', 'expense') then 'dr' else 'cr' end; v.is_system := false;
  else
    if (p ? 'type' and p ->> 'type' <> old.type::text) or (p ? 'bank' and (p -> 'bank' = 'true'::jsonb) is distinct from (coalesce(old.role = 'bank', false)))
      then perform private.fail('account', 'The account type cannot change'); end if;
    v.type := old.type; v.role := old.role; v.normal := old.normal; v.code := old.code; v.control := old.control; v.is_system := old.is_system;
  end if;
  if v.archived_at is not null then
    if v.is_system then perform private.fail('account', 'This account cannot be archived'); end if;
    if v.type in ('asset', 'liability', 'equity') and (select coalesce(sum(debit::numeric - credit), 0) from public.entry_lines where org_id = p_org and account_id = v.id) <> 0
      then perform private.fail('has_balance', 'Settle this account before archiving'); end if;
    if v.type in ('income', 'expense') and not exists (select 1 from public.accounts where org_id = p_org and type = v.type and archived_at is null and id <> v.id)
      then perform private.fail('account', 'Keep at least one active ' || v.type::text || ' account'); end if;
  end if;
  if old.id is null then
    insert into public.accounts (id, org_id, code, name, type, normal, role, control, is_system, archived_at)
    values (v.id, p_org, v.code, v.name, v.type, v.normal, v.role, v.control, v.is_system, v.archived_at) returning * into v;
  elsif (old.name, old.archived_at) is distinct from (v.name, v.archived_at) then
    update public.accounts set name = v.name, archived_at = v.archived_at where org_id = p_org and id = v.id returning * into v;
  else v := old; end if;
  result := to_jsonb(v); if op is not null then return private.remember(p_org, op, 'save_account', h, result); end if; return result;
end $$;

create function public.save_item(p_org uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare old public.items; v public.items; j jsonb; result jsonb; op uuid; h text := md5(p::text);
begin
  perform private.begin_write(p_org); op := private.j_uuid(p, 'op_id');
  if op is not null then result := private.replay(p_org, op, 'save_item', h); if result is not null then return result; end if; end if;
  select * into old from public.items where org_id = p_org and id = private.j_uuid(p, 'id');
  j := case when old.id is null then jsonb_build_object('unit', 'pcs', 'sale_price', 0) else to_jsonb(old) end || p;
  v.id := private.j_uuid(p, 'id'); if v.id is null then perform private.fail('invalid', 'Choose an item ID'); end if;
  v.name := private.text_field(j, 'name', 60, true); v.sku := nullif(private.text_field(j, 'sku', 30), '');
  v.unit := private.text_field(j, 'unit', 12, true); v.sale_price := private.j_int(j, 'sale_price', 0, 99999999999, 'Enter an amount');
  v.income_account_id := private.j_uuid(j, 'income_account_id'); perform private.account_of(p_org, v.income_account_id, 'income');
  perform private.check_archived(p_org, jsonb_build_object('income_account_id', v.income_account_id), coalesce(to_jsonb(old), '{}'));
  v.archived_at := private.archive_time(p, old.archived_at);
  if exists (select 1 from public.items where org_id = p_org and lower(name) = lower(v.name) and id <> v.id)
    then perform private.fail('name_taken', 'An item called ' || v.name || ' already exists'); end if;
  if v.sku is not null and exists (select 1 from public.items where org_id = p_org and lower(sku) = lower(v.sku) and id <> v.id)
    then perform private.fail('sku_taken', 'This SKU is already used'); end if;
  if v.archived_at is not null and (select coalesce(sum(qty), 0) from public.entry_lines where org_id = p_org and item_id = v.id) <> 0
    then perform private.fail('has_stock', 'Clear this item''s stock before archiving'); end if;
  if old.id is null then
    insert into public.items (id, org_id, name, sku, unit, sale_price, income_account_id, archived_at)
    values (v.id, p_org, v.name, v.sku, v.unit, v.sale_price, v.income_account_id, v.archived_at) returning * into v;
  elsif (old.name, old.sku, old.unit, old.sale_price, old.income_account_id, old.archived_at) is distinct from (v.name, v.sku, v.unit, v.sale_price, v.income_account_id, v.archived_at) then
    update public.items set name = v.name, sku = v.sku, unit = v.unit, sale_price = v.sale_price, income_account_id = v.income_account_id, archived_at = v.archived_at where org_id = p_org and id = v.id returning * into v;
  else v := old; end if;
  result := to_jsonb(v); if op is not null then return private.remember(p_org, op, 'save_item', h, result); end if; return result;
end $$;

create function public.save_organization(p_org uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare old public.organizations; v public.organizations; j jsonb; result jsonb; op uuid; h text := md5(p::text);
begin
  perform private.begin_write(p_org);
  if not exists (select 1 from public.members where org_id = p_org and user_id = auth.uid() and active and role = 'owner')
    then perform private.fail('forbidden', 'Only the owner can change business settings'); end if;
  op := private.j_uuid(p, 'op_id');
  if op is not null then result := private.replay(p_org, op, 'save_organization', h); if result is not null then return result; end if; end if;
  select * into old from public.organizations where id = p_org; j := to_jsonb(old) || p;
  v.name := private.text_field(j, 'name', 80, true); v.phone := private.text_field(j, 'phone', 30); v.address := private.text_field(j, 'address', 200);
  v.fy_start_month := private.j_int(j, 'fy_start_month', 1, 12, 'Choose a financial year start month');
  if (old.name, old.phone, old.address, old.fy_start_month) is distinct from (v.name, v.phone, v.address, v.fy_start_month) then
    update public.organizations set name = v.name, phone = v.phone, address = v.address, fy_start_month = v.fy_start_month where id = p_org returning * into v;
  else v := old; end if;
  result := to_jsonb(v); if op is not null then return private.remember(p_org, op, 'save_organization', h, result); end if; return result;
end $$;

create function public.save_profile(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare old public.profiles; v public.profiles; j jsonb;
begin
  perform private.require_auth();
  -- A profile belongs to the user, so serialize it independently of businesses.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(auth.uid()::text, 0));
  select * into old from public.profiles where user_id = auth.uid(); j := coalesce(to_jsonb(old), '{}') || p;
  v.name := private.text_field(j, 'name', 60, true); v.photo_path := private.text_field(j, 'photo_path', 300);
  insert into public.profiles (user_id, name, photo_path) values (auth.uid(), v.name, v.photo_path)
  on conflict (user_id) do update set name = excluded.name, photo_path = excluded.photo_path, updated_at = now()
    where (profiles.name, profiles.photo_path) is distinct from (excluded.name, excluded.photo_path);
  select * into v from public.profiles where user_id = auth.uid(); return to_jsonb(v);
end $$;

revoke execute on function public.create_organization(text,text), public.save_person(uuid,jsonb), public.save_account(uuid,jsonb),
  public.save_item(uuid,jsonb), public.save_organization(uuid,jsonb), public.save_profile(jsonb) from public, anon;
grant execute on function public.create_organization(text,text), public.save_person(uuid,jsonb), public.save_account(uuid,jsonb),
  public.save_item(uuid,jsonb), public.save_organization(uuid,jsonb), public.save_profile(jsonb) to authenticated;

revoke execute on function private.require_auth(), private.text_field(jsonb,text,integer,boolean),
  private.archive_time(jsonb,timestamptz) from public, anon, authenticated;

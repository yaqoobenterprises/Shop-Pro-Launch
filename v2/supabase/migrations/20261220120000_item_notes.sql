-- Task 07: optional item note, preserving the existing RPC boundary.
alter table public.items add column note text check (char_length(note) <= 200);
create or replace function public.save_item(p_org uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare old public.items; v public.items; j jsonb; result jsonb; op uuid; h text := md5(p::text);
begin
  perform private.begin_write(p_org); op := private.j_uuid(p, 'op_id');
  if op is not null then result := private.replay(p_org, op, 'save_item', h); if result is not null then return result; end if; end if;
  select * into old from public.items where org_id = p_org and id = private.j_uuid(p, 'id');
  j := case when old.id is null then jsonb_build_object('unit', 'pcs', 'sale_price', 0) else to_jsonb(old) end || p;
  v.id := private.j_uuid(p, 'id'); if v.id is null then perform private.fail('invalid', 'Choose an item ID'); end if;
  v.note := nullif(private.text_field(j, 'note', 200), ''); v.name := private.text_field(j, 'name', 60, true); v.sku := nullif(private.text_field(j, 'sku', 30), '');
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
    insert into public.items (id, org_id, name, sku, unit, sale_price, income_account_id, archived_at, note)
    values (v.id, p_org, v.name, v.sku, v.unit, v.sale_price, v.income_account_id, v.archived_at, v.note) returning * into v;
  elsif (old.name, old.sku, old.unit, old.sale_price, old.income_account_id, old.archived_at, old.note) is distinct from (v.name, v.sku, v.unit, v.sale_price, v.income_account_id, v.archived_at, v.note) then
    update public.items set name = v.name, sku = v.sku, unit = v.unit, sale_price = v.sale_price, income_account_id = v.income_account_id, archived_at = v.archived_at, note = v.note where org_id = p_org and id = v.id returning * into v;
  else v := old; end if;
  result := to_jsonb(v); if op is not null then return private.remember(p_org, op, 'save_item', h, result); end if; return result;
end $$;


revoke execute on function public.save_item(uuid,jsonb) from public, anon;
grant execute on function public.save_item(uuid,jsonb) to authenticated;

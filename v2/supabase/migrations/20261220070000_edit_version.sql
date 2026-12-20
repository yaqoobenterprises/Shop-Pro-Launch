-- Task 04c: conflicts track user edits; version still tracks every sync change.
alter table public.entries add column edit_version integer not null default 1;
comment on column public.entries.edit_version is 'User edit counter for update/delete conflicts; derivation only changes version.';
-- Existing request fields p.version and p_version now carry edit_version.

create or replace function public.update_entry(p_org uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e public.entries; op uuid; h text := md5(p::text); result jsonb; d date; i jsonb; persons uuid[]; items uuid[]; new_person_ids uuid[];
begin
  perform private.begin_write(p_org); op := private.j_uuid(p, 'op_id');
  result := private.replay(p_org, op, 'update_entry', h); if result is not null then return result; end if;
  select * into e from public.entries where org_id = p_org and entries.id = private.j_uuid(p, 'id');
  if e.id is null or e.deleted_at is not null then perform private.fail('not_found', 'This entry no longer exists'); end if;
  if e.kind = 'close' then perform private.fail('locked', 'Reopen the books to change a closing entry'); end if;
  if private.j_int(p, 'version', 1, 2147483647, 'Choose an entry version') <> e.edit_version then perform private.fail('conflict', 'Changed on another device'); end if;
  if p ? 'kind' and p ->> 'kind' <> e.kind::text then perform private.fail('kind', 'The entry type cannot change'); end if;
  d := private.input_date(p); perform private.check_date(p_org, e.date); perform private.check_date(p_org, d);
  if char_length(coalesce(p ->> 'memo', '')) > 200 then perform private.fail('memo', 'Keep the note within 200 characters'); end if;
  i := coalesce(p -> 'input', '{}'); perform private.check_archived(p_org, i, e.input); perform private.check_person_refs(p_org, i);
  new_person_ids := private.refs(i, 'person_id');
  persons := new_person_ids || e.person_ids; items := private.refs(i, 'item_id') || e.item_ids;
  update public.entries set edit_version = e.edit_version + 1, date = d, memo = coalesce(p ->> 'memo', ''), input = i, person_id = private.j_uuid(i, 'person_id'), person_ids = new_person_ids, item_ids = private.refs(i, 'item_id') where entries.id = e.id;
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
  if p_version is distinct from e.edit_version then perform private.fail('conflict', 'Changed on another device'); end if;
  perform private.check_date(p_org, e.date);
  update public.entries set edit_version = e.edit_version + 1, deleted_at = now() where id = e.id;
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
  update public.entries set edit_version = e.edit_version + 1, deleted_at = null where id = e.id;
  perform private.rebuild(p_org, e.date, e.no, e.person_ids, e.item_ids, e.id);
  perform private.check_people(p_org, e.person_ids);
  return private.remember(p_org, p_op_id, 'restore_entry', h, private.entry_json(e.id));
end $$;

revoke execute on function public.update_entry(uuid,jsonb), public.delete_entry(uuid,uuid,integer,uuid), public.restore_entry(uuid,uuid,uuid) from public, anon;
grant execute on function public.update_entry(uuid,jsonb), public.delete_entry(uuid,uuid,integer,uuid), public.restore_entry(uuid,uuid,uuid) to authenticated;

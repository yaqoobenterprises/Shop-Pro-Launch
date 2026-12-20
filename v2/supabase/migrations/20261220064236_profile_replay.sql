-- Task 04: approved user-scoped replay for queued profile writes.
create table private.profile_requests (
  user_id uuid not null,
  key uuid not null,
  request_hash text not null,
  result jsonb not null,
  primary key (user_id, key)
);
revoke all on private.profile_requests from public, anon, authenticated;

create or replace function public.save_profile(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare old public.profiles; v public.profiles; j jsonb; op uuid;
  h text := md5(p::text); remembered private.profile_requests; result jsonb;
begin
  perform private.require_auth();
  -- Profiles are user-scoped; this lock is shared with the existing profile path.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(auth.uid()::text, 0));
  op := private.j_uuid(p, 'op_id');
  if op is not null then
    select * into remembered from private.profile_requests where user_id = auth.uid() and key = op;
    if found then
      if remembered.request_hash <> h then perform private.fail('idempotency', 'This request was already used'); end if;
      return remembered.result;
    end if;
  end if;
  select * into old from public.profiles where user_id = auth.uid(); j := coalesce(to_jsonb(old), '{}') || p;
  v.name := private.text_field(j, 'name', 60, true); v.photo_path := private.text_field(j, 'photo_path', 300);
  insert into public.profiles (user_id, name, photo_path) values (auth.uid(), v.name, v.photo_path)
  on conflict (user_id) do update set name = excluded.name, photo_path = excluded.photo_path, updated_at = now()
    where (profiles.name, profiles.photo_path) is distinct from (excluded.name, excluded.photo_path);
  select * into v from public.profiles where user_id = auth.uid(); result := to_jsonb(v);
  if op is not null then
    insert into private.profile_requests (user_id, key, request_hash, result) values (auth.uid(), op, h, result);
  end if;
  return result;
end $$;
revoke execute on function public.save_profile(jsonb) from public, anon;
grant execute on function public.save_profile(jsonb) to authenticated;

-- Photos for profiles and people, in the private Storage bucket "avatars" (DATABASE_PLAN: private, no public URLs).
--   users/<user_id>/<file>.jpg         readable and writable only by that user
--   <org_id>/people/<file>.jpg         readable and writable by active members of that business
-- Every policy also requires private.mfa_ok(), like the table policies.
-- The database stores only the path (profiles.photo_path, people.photo_path, written through save_profile and save_person).
-- Skipped where Storage is not installed (PGlite unit tests).
do $$
declare
  allowed text := $x$bucket_id = 'avatars' and (select private.mfa_ok()) and (
      ((storage.foldername(name))[1] = 'users' and (storage.foldername(name))[2] = (select auth.uid())::text
        and pg_catalog.array_length(storage.foldername(name), 1) = 2)
      or ((storage.foldername(name))[2] = 'people' and pg_catalog.array_length(storage.foldername(name), 1) = 2
        and (storage.foldername(name))[1] in (select o::text from private.my_orgs() o))
    )$x$;
begin
  if pg_catalog.to_regclass('storage.buckets') is null or pg_catalog.to_regclass('storage.objects') is null
    or pg_catalog.to_regprocedure('storage.foldername(text)') is null then
    raise notice 'Storage is not installed; avatars bucket skipped';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('avatars', 'avatars', false, 262144, array['image/jpeg', 'image/webp'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;
  execute 'drop policy if exists avatars_read on storage.objects';
  execute 'drop policy if exists avatars_insert on storage.objects';
  execute 'drop policy if exists avatars_update on storage.objects';
  execute 'drop policy if exists avatars_delete on storage.objects';
  execute format('create policy avatars_read on storage.objects for select to authenticated using (%s)', allowed);
  execute format('create policy avatars_insert on storage.objects for insert to authenticated with check (%s)', allowed);
  execute format('create policy avatars_update on storage.objects for update to authenticated using (%s) with check (%s)', allowed, allowed);
  execute format('create policy avatars_delete on storage.objects for delete to authenticated using (%s)', allowed);
end $$;

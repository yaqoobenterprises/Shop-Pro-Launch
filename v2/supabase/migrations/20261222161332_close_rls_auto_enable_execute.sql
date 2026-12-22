-- rls_auto_enable() is the event-trigger function behind the ensure_rls event
-- trigger, created by the Supabase dashboard (not by these migrations).
-- Event triggers fire without an EXECUTE check, so no API role needs to call it.
-- Applied to production on 22 Dec 2026 after a fresh encrypted backup.
do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end
$$;

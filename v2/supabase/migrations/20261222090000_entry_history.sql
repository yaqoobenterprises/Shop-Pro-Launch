-- Audit F-003: an append-only history of every entry the owner creates, edits, deletes or restores:
-- who (auth user), when, and the entry with its journal lines before and after.
-- Audit F-015: the profile read policy evaluates auth.uid() once per statement.
--
-- Design: triggers on public.entries, so every write path (post, update, delete, restore, and any
-- future one) is recorded without changing a posting function or the derivation (engine parity).
--   * BEFORE UPDATE that changes edit_version (a user action; derivation only changes version):
--     records the action, the actor and the entry with its lines as they were.
--   * AFTER INSERT: records a 'create'.
--   * A deferred constraint trigger fills "after" at commit, once the lines are re-derived.
-- Lines of other entries that are re-derived as a consequence (stock cost, balances) follow
-- deterministically from the recorded inputs and are not copied.

create table public.entry_history (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id),
  entry_id uuid not null,
  action text not null check (action in ('create', 'edit', 'delete', 'restore')),
  actor uuid,
  at timestamptz not null default now(),
  tx bigint not null default txid_current(),
  before jsonb,
  after jsonb
);
comment on table public.entry_history is 'Append-only record of entry changes: actor, time, entry and lines before and after (audit F-003).';
create index entry_history_entry_idx on public.entry_history (org_id, entry_id, id);
create index entry_history_open_idx on public.entry_history (entry_id, tx) where after is null;

alter table public.entry_history enable row level security;
create policy member_read on public.entry_history for select to authenticated using (org_id in (select private.my_orgs()));
create policy mfa_required on public.entry_history as restrictive for all to authenticated using ((select private.mfa_ok()));
revoke all on public.entry_history from public, anon, authenticated;
grant select on public.entry_history to authenticated;

create function private.history_before() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.entry_history (org_id, entry_id, action, actor, before)
  values (old.org_id, old.id,
    case when old.deleted_at is null and new.deleted_at is not null then 'delete'
         when old.deleted_at is not null and new.deleted_at is null then 'restore'
         else 'edit' end,
    auth.uid(), private.entry_json(old.id));
  return new;
end $$;

create function private.history_created() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.entry_history (org_id, entry_id, action, actor) values (new.org_id, new.id, 'create', auth.uid());
  return null;
end $$;

create function private.history_after() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.entry_history set after = private.entry_json(new.id)
  where entry_id = new.id and tx = txid_current() and after is null;
  return null;
end $$;

-- History rows never change or disappear, except that "after" is filled once at commit.
create function private.history_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then perform private.fail('locked', 'Entry history cannot be changed'); end if;
  if old.after is not null or (to_jsonb(new) - 'after') is distinct from (to_jsonb(old) - 'after') then
    perform private.fail('locked', 'Entry history cannot be changed');
  end if;
  return new;
end $$;

create trigger entries_history_before before update on public.entries
  for each row when (new.edit_version is distinct from old.edit_version) execute function private.history_before();
create trigger entries_history_created after insert on public.entries
  for each row execute function private.history_created();
create constraint trigger entries_history_after after insert or update on public.entries
  deferrable initially deferred for each row execute function private.history_after();
create trigger entry_history_guard before update or delete on public.entry_history
  for each row execute function private.history_guard();
create trigger entry_history_no_truncate before truncate on public.entry_history execute function private.no_truncate();

revoke execute on function private.history_before(), private.history_created(), private.history_after(), private.history_guard() from public, anon, authenticated;

-- F-015: one auth.uid() per statement instead of per row.
drop policy member_read on public.profiles;
create policy member_read on public.profiles for select to authenticated using (
  user_id = (select auth.uid())
  or user_id in (select m.user_id from public.members m where m.org_id in (select private.my_orgs()))
);

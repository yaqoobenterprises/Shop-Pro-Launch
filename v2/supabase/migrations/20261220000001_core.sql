-- Shop Pro v2 · core schema
-- One business = one organization. Money is bigint paisa. Quantities are numeric(14,3).
-- Clients never write tables directly: every write goes through the RPCs in 0002.

create schema if not exists private;
revoke all on schema private from public;

-- ───────────────────────── types

create type public.account_type as enum ('asset', 'liability', 'equity', 'income', 'expense');
create type public.person_kind as enum ('customer', 'supplier', 'lender');
create type public.account_role as enum (
  'cash', 'bank', 'receivable', 'supplier_advance', 'inventory',
  'payable', 'customer_advance', 'loan', 'capital', 'drawings', 'profit', 'cogs'
);
create type public.entry_kind as enum (
  'sale', 'purchase', 'expense', 'receive', 'pay', 'transfer',
  'owner_in', 'owner_out', 'loan_in', 'loan_out', 'stock_adjust',
  'opening', 'journal', 'close'
);

-- ───────────────────────── tables

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  currency char(3) not null default 'PKR',
  timezone text not null default 'Asia/Karachi',
  fy_start_month smallint not null default 7 check (fy_start_month between 1 and 12),
  lock_date date,
  phone text check (char_length(phone) <= 30),
  address text check (char_length(address) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1
);

create table private.counters (
  org_id uuid primary key references public.organizations (id) on delete cascade,
  next_entry_no bigint not null default 1
);

create table public.members (
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null,
  role text not null default 'owner' check (role in ('owner', 'staff')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index members_user_idx on public.members (user_id) where active;

create table public.profiles (
  user_id uuid primary key,
  name text not null default '' check (char_length(name) <= 60),
  photo_path text check (char_length(photo_path) <= 300),
  updated_at timestamptz not null default now()
);

create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  code integer not null check (code between 1000 and 5999),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  type public.account_type not null,
  normal char(2) not null check (normal in ('dr', 'cr')),
  role public.account_role,
  control public.person_kind,
  is_system boolean not null default false,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1,
  unique (org_id, code),
  unique (org_id, id),
  check ((control is null) = (role is null or role not in ('receivable', 'supplier_advance', 'payable', 'customer_advance', 'loan')))
);
create unique index accounts_name_uq on public.accounts (org_id, lower(name));
create unique index accounts_role_uq on public.accounts (org_id, role) where role is not null and role <> 'bank';

create table public.people (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  kind public.person_kind not null,
  phone text check (char_length(phone) <= 30),
  note text check (char_length(note) <= 200),
  photo_path text check (char_length(photo_path) <= 300),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1,
  unique (org_id, id)
);
create unique index people_name_uq on public.people (org_id, kind, lower(name));

create table public.items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  sku text check (char_length(sku) <= 30),
  unit text not null default 'pcs' check (char_length(btrim(unit)) between 1 and 12),
  sale_price bigint not null default 0 check (sale_price between 0 and 99999999999),
  income_account_id uuid not null,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1,
  unique (org_id, id),
  foreign key (org_id, income_account_id) references public.accounts (org_id, id)
);
create unique index items_name_uq on public.items (org_id, lower(name));
create unique index items_sku_uq on public.items (org_id, lower(sku)) where sku is not null and sku <> '';

create table public.entries (
  id uuid primary key,                          -- made by the client, so offline entries keep their id
  org_id uuid not null references public.organizations (id) on delete cascade,
  no bigint not null,                           -- assigned by the server, in posting order
  date date not null,
  kind public.entry_kind not null,
  memo text not null default '' check (char_length(memo) <= 200),
  input jsonb not null default '{}'::jsonb,     -- what the user typed; lines are derived from it
  person_id uuid,
  item_ids uuid[] not null default '{}',
  amount bigint not null default 0,
  device_id text check (char_length(device_id) <= 64),
  created_by uuid default auth.uid(),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1,
  unique (org_id, no),
  unique (org_id, id),
  foreign key (org_id, person_id) references public.people (org_id, id)
);
create index entries_date_idx on public.entries (org_id, date, no) where deleted_at is null;
create index entries_person_idx on public.entries (org_id, person_id, date, no) where deleted_at is null and person_id is not null;
create index entries_items_idx on public.entries using gin (item_ids) where deleted_at is null;

create table public.entry_lines (
  id bigint generated always as identity primary key,
  org_id uuid not null,
  entry_id uuid not null,
  entry_no bigint not null,
  date date not null,
  account_id uuid not null,
  person_id uuid,
  item_id uuid,
  qty numeric(14, 3),                           -- signed: + in, − out (inventory lines only)
  debit bigint not null default 0,
  credit bigint not null default 0,
  foreign key (org_id, entry_id) references public.entries (org_id, id) on delete cascade,
  foreign key (org_id, account_id) references public.accounts (org_id, id),
  foreign key (org_id, person_id) references public.people (org_id, id),
  foreign key (org_id, item_id) references public.items (org_id, id),
  check (debit between 0 and 99999999999 and credit between 0 and 99999999999),
  check (not (debit > 0 and credit > 0)),
  check ((item_id is null) = (qty is null)),
  check (debit > 0 or credit > 0 or (item_id is not null and qty <> 0))
);
create index lines_entry_idx on public.entry_lines (entry_id);
create index lines_account_idx on public.entry_lines (org_id, account_id, date, entry_no);
create index lines_person_idx on public.entry_lines (org_id, account_id, person_id, date, entry_no) where person_id is not null;
create index lines_item_idx on public.entry_lines (org_id, item_id, date, entry_no) where item_id is not null;

create table public.closings (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  through date not null,
  entry_id uuid not null,
  created_at timestamptz not null default now(),
  unique (org_id, through),
  foreign key (org_id, entry_id) references public.entries (org_id, id)
);

-- Results of write calls, so a retried request returns the first answer instead of posting twice.
create table private.requests (
  org_id uuid not null references public.organizations (id) on delete cascade,
  key uuid not null,
  fn text not null,
  request_hash text not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key (org_id, key)
);

-- Change feed for offline pull. Writes per organization are serialized (see private.begin_write),
-- so seq order equals commit order within an organization.
create table public.sync_changes (
  seq bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  table_name text not null,
  row_id uuid not null,
  version integer not null,
  changed_at timestamptz not null default now()
);
create index sync_changes_org_idx on public.sync_changes (org_id, seq);

-- ───────────────────────── triggers

create function private.bump_version() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.version := old.version + 1;
  new.updated_at := now();
  return new;
end $$;

create function private.log_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.sync_changes (org_id, table_name, row_id, version)
  values (case when tg_table_name = 'organizations' then new.id else new.org_id end, tg_table_name, new.id, new.version);
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['organizations', 'accounts', 'people', 'items', 'entries'] loop
    execute format('create trigger %I before update on public.%I for each row execute function private.bump_version()', t || '_version', t);
    execute format('create trigger %I after insert or update on public.%I for each row execute function private.log_change()', t || '_sync', t);
  end loop;
end $$;

-- Every entry must balance when the transaction commits.
create function private.check_balanced() returns trigger
language plpgsql set search_path = '' as $$
declare v_entry uuid := coalesce(new.entry_id, old.entry_id); v_diff bigint;
begin
  select coalesce(sum(debit - credit), 0) into v_diff from public.entry_lines where entry_id = v_entry;
  if v_diff <> 0 then
    raise exception using message = 'Entry does not balance', hint = 'unbalanced', errcode = 'P0001';
  end if;
  return null;
end $$;

create constraint trigger entry_lines_balanced
  after insert or update or delete on public.entry_lines
  deferrable initially deferred
  for each row execute function private.check_balanced();

create function private.no_truncate() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Financial tables cannot be truncated';
end $$;

create trigger entries_no_truncate before truncate on public.entries execute function private.no_truncate();
create trigger entry_lines_no_truncate before truncate on public.entry_lines execute function private.no_truncate();

-- ───────────────────────── access

create function private.my_orgs() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select org_id from public.members where user_id = auth.uid() and active
$$;

-- Users who enrolled a second factor must have verified it in this session.
create function private.mfa_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified')
      or coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
$$;

do $$
declare t text;
begin
  foreach t in array array['accounts', 'people', 'items', 'entries', 'entry_lines', 'closings', 'sync_changes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy member_read on public.%I for select to authenticated using (org_id in (select private.my_orgs()))', t);
    execute format('create policy mfa_required on public.%I as restrictive for all to authenticated using ((select private.mfa_ok()))', t);
  end loop;
end $$;

alter table public.organizations enable row level security;
create policy member_read on public.organizations for select to authenticated using (id in (select private.my_orgs()));
create policy mfa_required on public.organizations as restrictive for all to authenticated using ((select private.mfa_ok()));

alter table public.members enable row level security;
create policy member_read on public.members for select to authenticated using (org_id in (select private.my_orgs()));
create policy mfa_required on public.members as restrictive for all to authenticated using ((select private.mfa_ok()));

alter table public.profiles enable row level security;
create policy member_read on public.profiles for select to authenticated using (
  user_id = auth.uid()
  or user_id in (select m.user_id from public.members m where m.org_id in (select private.my_orgs()))
);

revoke all on all tables in schema public from public, anon, authenticated;
grant select on all tables in schema public to authenticated;
revoke all on all tables in schema private from public, anon, authenticated;

grant usage on schema private to authenticated;
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.my_orgs() to authenticated;
grant execute on function private.mfa_ok() to authenticated;

alter default privileges in schema public revoke all on tables from public, anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
alter default privileges in schema private revoke execute on functions from public, anon, authenticated;

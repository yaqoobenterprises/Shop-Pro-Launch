-- Step 3 of the plan: fast books for a busy shop, and limits. Design and proof: v2/docs/step-3-design.md.
-- No entry, line or amount is changed. To undo: v2/supabase/undo/20270102090000_fast_books.sql.
--
-- Adding an old entry, or changing one, works out every later entry of the same item or person again. Each of them
-- used to add up the whole past. Now private.positions notes, about every 50 lines, what the past came to, and only
-- the lines after the nearest note are added. The lines stay the truth: without any notes every answer is the same.

-- ───────────────────────── one transaction, and nobody saves meanwhile

do $$ begin perform set_config('shop_pro.fast_books', txid_current()::text, false); end $$;
do $$
begin
  if current_setting('shop_pro.fast_books') <> txid_current()::text then
    raise exception 'Run this file in one transaction. Nothing was changed';
  end if;
  -- Gives up rather than hold the shop. A save takes its business's row in private.counters first, so a save that
  -- has begun is finished first, and a new one waits there and then goes on with the new functions.
  perform set_config('lock_timeout', '5s', true);
  lock table private.counters in exclusive mode;
  lock table public.entries, public.entry_lines in share row exclusive mode;
end $$;

-- ───────────────────────── the notes

-- What all lines of one item or person in one account come to, before entry `no` of `date`.
create table private.positions (
  org_id uuid not null references public.organizations (id) on delete cascade,
  account_id uuid not null,
  subject uuid not null,                        -- an item or a person
  date date not null,
  no bigint not null,
  qty numeric not null,                         -- 0 for a person
  value numeric not null,                       -- debit less credit, in paisa
  primary key (org_id, account_id, subject, date, no)
);
-- The same for the sales and sale returns of an item. Made only when a return needs it.
create table private.sold_positions (
  org_id uuid not null references public.organizations (id) on delete cascade,
  item_id uuid not null,
  date date not null,
  no bigint not null,
  qty numeric not null,                         -- sold and not yet returned
  cost numeric not null,                        -- what those cost
  max_price numeric,                            -- the highest price it was sold for
  prices jsonb not null,                        -- { price: [quantity sold, quantity returned] }
  primary key (org_id, item_id, date, no)
);
alter table private.positions enable row level security;
alter table private.sold_positions enable row level security;
revoke all on private.positions, private.sold_positions from public, anon, authenticated;

-- A note is right only while the lines before it stay as they are: whoever adds, changes or removes a line, the later
-- notes of its item or person go. They are made again when needed.
create function private.drop_positions() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op <> 'DELETE' then
    delete from private.positions p where p.org_id = new.org_id and p.account_id = new.account_id
      and p.subject = coalesce(new.item_id, new.person_id) and (p.date, p.no) > (new.date, new.entry_no);
    if new.item_id is not null then
      delete from private.sold_positions p where p.org_id = new.org_id and p.item_id = new.item_id and (p.date, p.no) > (new.date, new.entry_no);
    end if;
  end if;
  if tg_op <> 'INSERT' then
    delete from private.positions p where p.org_id = old.org_id and p.account_id = old.account_id
      and p.subject = coalesce(old.item_id, old.person_id) and (p.date, p.no) > (old.date, old.entry_no);
    if old.item_id is not null then
      delete from private.sold_positions p where p.org_id = old.org_id and p.item_id = old.item_id and (p.date, p.no) > (old.date, old.entry_no);
    end if;
  end if;
  return null;
end $$;
create trigger entry_lines_positions_in after insert on public.entry_lines
  for each row when (new.item_id is not null or new.person_id is not null) execute function private.drop_positions();
create trigger entry_lines_positions_out after delete on public.entry_lines
  for each row when (old.item_id is not null or old.person_id is not null) execute function private.drop_positions();
create trigger entry_lines_positions_changed after update on public.entry_lines
  for each row execute function private.drop_positions();

-- The sale a return belongs to. Null, never an error, when the id is not one: private.derive says what is wrong.
create function private.sale_of(input jsonb) returns uuid
language sql immutable set search_path = '' as $$
  select case when pg_input_is_valid(input ->> 'sale_id', 'uuid') then (input ->> 'sale_id')::uuid end
$$;
create index entries_sale_returns_idx on public.entries (org_id, private.sale_of(input)) where kind = 'sale_return' and deleted_at is null;
-- The last purchase that had a cost.
create index lines_last_cost_idx on public.entry_lines (org_id, item_id, date, entry_no, id) where qty > 0 and debit > 0;

-- ───────────────────────── look-ups

-- After more than this many lines since the nearest note, a new one is made.
create function private.note_after() returns integer language sql immutable set search_path = '' as $$ select 50 $$;

-- Quantity and value of an item before entry n of day d, plus the lines that entry has so far.
create function private.stock_at(org uuid, inventory uuid, item uuid, d date, n bigint, out qty numeric, out value numeric)
language plpgsql set search_path = '' as $$
declare p private.positions; seen bigint; own_qty numeric; own_value numeric;
begin
  select * into p from private.positions x where x.org_id = org and x.account_id = inventory and x.subject = item
    and (x.date, x.no) <= (d, n) order by x.date desc, x.no desc limit 1;
  select count(*),
      coalesce(sum(l.qty) filter (where (l.date, l.entry_no) <> (d, n)), 0),
      coalesce(sum(l.debit - l.credit) filter (where (l.date, l.entry_no) <> (d, n)), 0),
      coalesce(sum(l.qty) filter (where (l.date, l.entry_no) = (d, n)), 0),
      coalesce(sum(l.debit - l.credit) filter (where (l.date, l.entry_no) = (d, n)), 0)
    into seen, qty, value, own_qty, own_value
    from public.entry_lines l where l.org_id = org and l.item_id = item and l.account_id = inventory
      and (l.date, l.entry_no) >= (coalesce(p.date, '-infinity'), coalesce(p.no, 0)) and (l.date, l.entry_no) <= (d, n);
  qty := qty + coalesce(p.qty, 0); value := value + coalesce(p.value, 0);
  if seen > private.note_after() then
    insert into private.positions values (org, inventory, item, d, n, qty, value) on conflict do nothing;
  end if;
  qty := qty + own_qty; value := value + own_value;
end $$;

-- The balance of a person in an account before entry n of day d, the same way, plus the lines `entry` has so far.
create or replace function private.bal(org uuid, account uuid, person uuid, d date, n bigint, entry uuid) returns numeric
language plpgsql set search_path = '' as $$
declare p private.positions; seen bigint; before numeric; own numeric;
begin
  if person is null then                       -- the whole account, which nothing notes
    return (select coalesce(sum(l.debit::numeric - l.credit), 0) from public.entry_lines l
      where l.org_id = org and l.account_id = account and ((l.date, l.entry_no) < (d, n) or l.entry_id = entry));
  end if;
  select * into p from private.positions x where x.org_id = org and x.account_id = account and x.subject = person
    and (x.date, x.no) <= (d, n) order by x.date desc, x.no desc limit 1;
  select count(*),
      coalesce(sum(l.debit - l.credit) filter (where (l.date, l.entry_no) <> (d, n)), 0),
      coalesce(sum(l.debit - l.credit) filter (where l.entry_id = entry), 0)
    into seen, before, own
    from public.entry_lines l where l.org_id = org and l.account_id = account and l.person_id = person
      and (l.date, l.entry_no) >= (coalesce(p.date, '-infinity'), coalesce(p.no, 0)) and (l.date, l.entry_no) <= (d, n);
  before := before + coalesce(p.value, 0);
  if seen > private.note_after() then
    insert into private.positions values (org, account, person, d, n, 0, before) on conflict do nothing;
  end if;
  return before + own;
end $$;

-- What was sold of an item and not yet returned before entry n of day d (qty and cost also count the lines that entry
-- has so far), the highest price it was sold for, and how much was sold and came back at each price.
create function private.sold_at(org uuid, inventory uuid, item uuid, d date, n bigint,
  out qty numeric, out cost numeric, out max_price bigint, out prices jsonb)
language plpgsql set search_path = '' as $$
declare p private.sold_positions; seen bigint; own_qty numeric; own_cost numeric;
begin
  select * into p from private.sold_positions x where x.org_id = org and x.item_id = item
    and (x.date, x.no) <= (d, n) order by x.date desc, x.no desc limit 1;
  select count(*),
      -coalesce(sum(l.qty) filter (where (l.date, l.entry_no) <> (d, n)), 0),
      coalesce(sum(l.credit - l.debit) filter (where (l.date, l.entry_no) <> (d, n)), 0),
      -coalesce(sum(l.qty) filter (where (l.date, l.entry_no) = (d, n)), 0),
      coalesce(sum(l.credit - l.debit) filter (where (l.date, l.entry_no) = (d, n)), 0)
    into seen, qty, cost, own_qty, own_cost
    from public.entry_lines l join public.entries r on r.id = l.entry_id
    where l.org_id = org and l.item_id = item and l.account_id = inventory and r.kind in ('sale', 'sale_return')
      and (l.date, l.entry_no) >= (coalesce(p.date, '-infinity'), coalesce(p.no, 0)) and (l.date, l.entry_no) <= (d, n);
  qty := qty + coalesce(p.qty, 0); cost := cost + coalesce(p.cost, 0);
  with moved as (
    select r.kind = 'sale' as sold, private.j_qty(s, 'qty', false) as q, (s ->> 'unit_price')::numeric as price
      from (select distinct l.entry_id from public.entry_lines l where l.org_id = org and l.item_id = item and l.account_id = inventory
        and (l.date, l.entry_no) >= (coalesce(p.date, '-infinity'), coalesce(p.no, 0)) and (l.date, l.entry_no) < (d, n)) x
      join public.entries r on r.id = x.entry_id and r.kind in ('sale', 'sale_return')
      cross join lateral jsonb_array_elements(r.input -> 'items') s where private.j_uuid(s, 'item_id') = item
    union all
    select m.sold, m.q, m.price from private.moved_at(p.prices) m
  ), sums as (
    select price, coalesce(sum(q) filter (where sold), 0) s, coalesce(sum(q) filter (where not sold), 0) b from moved group by price
  )
  select coalesce(jsonb_object_agg(price, jsonb_build_array(s, b)), '{}'), (max(price) filter (where s > 0))::bigint into prices, max_price from sums;
  if seen > private.note_after() then
    insert into private.sold_positions values (org, item, d, n, qty, cost, max_price, prices) on conflict do nothing;
  end if;
  qty := qty + own_qty; cost := cost + own_cost;
end $$;

-- { price: [sold, returned] } as rows.
create function private.moved_at(prices jsonb) returns table (sold boolean, q numeric, price numeric)
language sql immutable set search_path = '' as $$
  select k.sold, (v.value ->> case when k.sold then 0 else 1 end)::numeric, v.key::numeric
    from jsonb_each(prices) v cross join (values (true), (false)) k(sold)
    where (v.value ->> case when k.sold then 0 else 1 end)::numeric > 0
$$;

-- The same for one sale and its returns before this one.
create function private.sale_prices(e public.entries, p_sale uuid, p_item uuid) returns jsonb
language sql stable set search_path = '' as $$
  with moved as (
    select r.kind = 'sale' as sold, private.j_qty(s, 'qty', false) as q, (s ->> 'unit_price')::numeric as price
      from public.entries r cross join lateral jsonb_array_elements(r.input -> 'items') s
      where r.id in (select p_sale union all select b.id from public.entries b
          where b.org_id = e.org_id and b.kind = 'sale_return' and b.deleted_at is null and private.sale_of(b.input) = p_sale)
        and r.org_id = e.org_id and r.deleted_at is null and (r.date, r.no) < (e.date, e.no) and private.j_uuid(s, 'item_id') = p_item
  ), sums as (
    select price, coalesce(sum(q) filter (where sold), 0) s, coalesce(sum(q) filter (where not sold), 0) b from moved group by price
  )
  select coalesce(jsonb_object_agg(price, jsonb_build_array(s, b)), '{}') from sums
$$;

-- Units that can still come back at a price: at every price level, no more units come back at that price or
-- above than were sold at it or above. p_rows are the earlier rows of the same return.
create function private.room_at(prices jsonb, p_item uuid, p_price bigint, p_rows jsonb) returns numeric
language sql stable set search_path = '' as $$
  with moved as (
    select m.sold, m.q, m.price from private.moved_at(prices) m
    union all
    select false, private.j_qty(s, 'qty', false), (s ->> 'unit_price')::numeric
      from jsonb_array_elements(p_rows) s where private.j_uuid(s, 'item_id') = p_item
  ), levels as (select p_price::numeric as price union select price from moved where not sold and price < p_price)
  select greatest(0, min((select coalesce(sum(case when m.sold then m.q else -m.q end), 0) from moved m where m.price >= levels.price))) from levels
$$;

-- What q units added without a cost are worth: the average of the stock, or the last cost when there is none.
create or replace function private.unit_cost(org uuid, item uuid, d date, n bigint, entry uuid, q numeric) returns numeric
language sql volatile set search_path = '' as $$
  select case when s.qty > 0 then q * s.value / s.qty
    else coalesce((select q * l.debit::numeric / l.qty from public.entry_lines l
      where l.org_id = org and l.item_id = item and (l.date, l.entry_no) <= (d, n) and l.qty > 0 and l.debit > 0
      order by l.date desc, l.entry_no desc, l.id desc limit 1), 0) end
  from private.stock_at(org, private.role_acct(org, 'inventory'), item, d, n) s
$$;

-- No person's balance goes below zero, from entry n of day d on. What is before it has not changed.
-- The defaults are for a save that began before this file and waited for it: it still asks with two arguments.
drop function private.check_people(uuid, uuid[]);
create or replace function private.check_people(org uuid, persons uuid[], d date default '-infinity', n bigint default 0) returns void
language plpgsql set search_path = '' as $$
declare r record;
begin
  select x.*, p.name person_name, a.name account_name into r from (
    select l.person_id, l.account_id, l.date, l.entry_no,
      o.before + sum(sum((l.debit - l.credit) * o.sign)) over (partition by l.account_id, l.person_id order by l.date, l.entry_no) balance
    from (
      select a.id account_id, t.person, s.sign, s.sign * private.bal(org, a.id, t.person, d, n, null) before
        from public.accounts a cross join (select distinct unnest(persons) person) t
        cross join lateral (select case when a.normal = 'dr' then 1 else -1 end sign) s
        where a.org_id = org and a.control is not null
        offset 0                                -- worked out once per person and account, not once per line
    ) o
    join public.entry_lines l on l.org_id = org and l.account_id = o.account_id and l.person_id = o.person and (l.date, l.entry_no) >= (d, n)
    group by l.person_id, l.account_id, l.date, l.entry_no, o.before
  ) x join public.people p on p.id = x.person_id join public.accounts a on a.id = x.account_id
    where x.balance < 0 order by x.date, x.entry_no, x.account_id limit 1;
  if found then perform private.fail('below_zero', r.person_name || '''s ' || lower(r.account_name) || ' would go below zero on ' || to_char(r.date, 'DD Mon YYYY')); end if;
end $$;

-- ───────────────────────── limits

-- How long a save may work out later entries. The server stops every request after 8 seconds without a clear reason.
create function private.save_time() returns interval language sql immutable set search_path = '' as $$ select interval '6 seconds' $$;

create or replace function private.rebuild(org uuid, from_date date, from_no bigint, persons uuid[], items uuid[], edited uuid) returns void
language plpgsql set search_path = '' as $$
declare chain uuid[]; id uuid; begun timestamptz := clock_timestamp();
begin
  select coalesce(array_agg(e.id order by e.date, e.no), '{}') into chain from public.entries e
    where e.org_id = org and e.deleted_at is null and e.kind <> 'close' and (e.date, e.no) >= (from_date, from_no)
      and (e.person_ids && persons or e.item_ids && items or e.id = edited);
  foreach id in array chain loop
    if clock_timestamp() - statement_timestamp() > private.save_time() and id is distinct from edited then
      -- The time went to waiting for another save of this business: the app sends this one again by itself.
      if begun - statement_timestamp() > interval '1 second' then
        raise exception using message = 'The books are busy. Try again', errcode = 'lock_not_available';
      end if;
      perform private.fail('too_many', 'This change would work out ' || to_char(cardinality(array_remove(chain, edited)), 'FM999,999,999')
        || ' later entries again, too many for one save. Nothing was changed. Leave this entry as it is and add a correction with today''s date');
    end if;
    perform private.derive(id, id is distinct from edited);
  end loop;
end $$;

-- New details may not be larger than this. Entries saved before the limit stay valid, and can be edited if they do not grow.
create or replace function private.check_size(new_input jsonb, old_input jsonb default null) returns void
language plpgsql immutable set search_path = '' as $$
declare bytes bigint := octet_length(new_input::text); item_rows integer := 0; old_rows integer := 0;
begin
  if bytes > 65536 and bytes > coalesce(octet_length(old_input::text), 0) then
    perform private.fail('too_large', 'This entry is too large to save. Split it into smaller entries');
  end if;
  if jsonb_typeof(new_input -> 'items') = 'array' then item_rows := jsonb_array_length(new_input -> 'items'); end if;
  if jsonb_typeof(old_input -> 'items') = 'array' then old_rows := jsonb_array_length(old_input -> 'items'); end if;
  if item_rows > 200 and item_rows > old_rows then
    perform private.fail('too_many_items', 'One entry can have up to 200 items. Split it into two');
  end if;
end $$;

-- ───────────────────────── the same rules, quicker look-ups

-- Every step, order, rounding and message is as in 20261228090000. Changed: stock_at, sold_at, sale_prices, room_at
-- and sale_of answer what item_state, issue_cost, return_room and sums over the whole past answered before.
create or replace function private.derive(entry_id uuid, touch boolean) returns void
language plpgsql set search_path = '' as $$
declare
  e public.entries; i jsonb; row jsonb; it public.items; a public.accounts;
  old_hash text; total bigint := 0; amount bigint; value bigint; split bigint;
  person uuid; money uuid; other uuid; q numeric; side text; dr bigint; cr bigint;
  sale public.entries; sold_q numeric; sold_cost bigint; back_q numeric; back_cost bigint; cost bigint;
  max_price bigint; free_q numeric; twin public.entries;
  price bigint; room numeric; bill_left bigint; free_cost bigint; back_rows jsonb := '[]';
  inv uuid; cogs uuid; stock record; sold record;
begin
  select * into e from public.entries where id = entry_id;
  if e.kind = 'close' then return; end if;
  inv := private.role_acct(e.org_id, 'inventory'); cogs := private.role_acct(e.org_id, 'cogs');
  i := e.input; old_hash := private.lines_hash(e.id);
  delete from public.entry_lines where entry_lines.entry_id = e.id;
  if jsonb_typeof(i) is distinct from 'object' then perform private.fail('invalid', 'Check the entry details'); end if;
  person := private.j_uuid(i, 'person_id'); money := private.j_uuid(i, 'money_account_id');
  if money is not null then perform private.money_acct(e.org_id, money); end if;
  if e.kind in ('sale', 'purchase', 'sale_return', 'purchase_return') then
    -- A return of a known sale: the sale is checked once, and together its returns never pay back more than the bill.
    if e.kind = 'sale_return' and private.j_uuid(i, 'sale_id') is not null then
      select * into sale from public.entries where org_id = e.org_id and id = private.j_uuid(i, 'sale_id');
      if sale.id is null or sale.kind <> 'sale' then perform private.fail('sale', 'Choose the original sale'); end if;
      if sale.deleted_at is not null then perform private.fail('sale', 'Sale #' || sale.no || ' has returns. Delete them first'); end if;
      if (sale.date, sale.no) > (e.date, e.no) then perform private.fail('sale', 'The return must be on or after the sale date'); end if;
      -- Audit A5: the return belongs to the sale's customer.
      if private.j_uuid(sale.input, 'person_id') is distinct from person then
        perform private.fail('person', case when private.j_uuid(sale.input, 'person_id') is null
          then 'Sale #' || sale.no || ' was a cash sale. Refund it from cash or bank'
          else 'This return must go to the customer on sale #' || sale.no end);
      end if;
      if i ? 'amount' then perform private.fail('item', 'Choose what came back from sale #' || sale.no); end if;
      select sale.amount - coalesce(sum(r.amount), 0) into bill_left from public.entries r
        where r.org_id = e.org_id and r.kind = 'sale_return' and r.deleted_at is null and r.id <> e.id
          and (r.date, r.no) < (e.date, e.no) and private.sale_of(r.input) = sale.id;
    end if;
    if i ? 'items' then
      if jsonb_typeof(i -> 'items') is distinct from 'array' then perform private.fail('item', 'Choose an item'); end if;
      for row in select * from jsonb_array_elements(i -> 'items') loop
        it := private.item_of(e.org_id, private.j_uuid(row, 'item_id'));
        q := private.j_qty(row, 'qty', false);
        -- Goods bought for one price (12 for Rs 1,000) carry that price as the row's amount, because the
        -- cost of one does not always come out in whole paisa. The amount wins over unit_cost.
        if e.kind in ('purchase', 'purchase_return') and row ? 'amount' then value := private.j_int(row, 'amount', 0, 99999999999, 'Enter an amount');
        else value := round(q * private.j_int(row, case when e.kind in ('sale', 'sale_return') then 'unit_price' else 'unit_cost' end, 0, 99999999999, 'Enter an amount')); end if;
        -- Prices are checked below, so this only trims the paisa that rounding parts of a unit can add.
        if sale.id is not null then value := least(value, greatest(bill_left, 0)); bill_left := bill_left - value; end if;
        total := total + value;
        if total > 99999999999 then perform private.fail('amount', 'Enter an amount'); end if;
        if e.kind = 'sale' then
          perform private.account_of(e.org_id, it.income_account_id, 'income');
          perform private.put(e, it.income_account_id, null, null, null, 0, value);
          -- Audit F-001: never sell stock that is not there; its cost would be a guess.
          select * into stock from private.stock_at(e.org_id, inv, it.id, e.date, e.no);
          if stock.qty < q then
            perform private.fail('stock', 'Not enough ' || it.name || ' in stock');
          end if;
          value := greatest(0, round(q * stock.value / stock.qty))::bigint;
          perform private.put(e, cogs, null, null, null, value, 0);
          perform private.put(e, inv, null, it.id, -q, 0, value);
        elsif e.kind = 'sale_return' then
          -- Goods come back: sales go down by the price, stock comes back at what it cost when it was sold.
          perform private.account_of(e.org_id, it.income_account_id, 'income');
          perform private.put(e, it.income_account_id, null, null, null, value, 0);
          price := private.j_int(row, 'unit_price', 0, 99999999999, 'Enter an amount');
          -- Audit A4: no return can bring back more than was sold and not yet returned, counting counter
          -- returns, returns of a known sale and the earlier rows of this entry together.
          select * into sold from private.sold_at(e.org_id, inv, it.id, e.date, e.no);
          free_q := sold.qty; free_cost := sold.cost; max_price := sold.max_price;
          if sale.id is null then
            if q > free_q then perform private.fail('qty', 'Only ' || trim_scale(greatest(free_q, 0)) || ' ' || it.name || ' sold and not yet returned'); end if;
            -- Without the sale, the most it was ever sold for is the most that can be paid back.
            if price > coalesce(max_price, 0) then
              perform private.fail('amount', 'The return price cannot be more than ' || private.rs(coalesce(max_price, 0)) || ', the highest price ' || it.name || ' was sold for');
            end if;
            -- The average cost of the units sold and not yet returned, so profit goes back to where it was.
            cost := round(q * greatest(free_cost, 0) / free_q);
          else
            -- Audit F-001: a return of a known sale takes back exactly that sale's cost, so a full
            -- return leaves profit and stock value as they were before the sale. Earlier returns of the
            -- same sale count first; the last unit returned carries the rounding remainder.
            select -coalesce(sum(l.qty), 0), coalesce(sum(l.credit), 0) into sold_q, sold_cost
              from public.entry_lines l join public.accounts acc on acc.id = l.account_id
              where l.entry_id = sale.id and l.item_id = it.id and acc.role = 'inventory';
            if sold_q <= 0 then perform private.fail('item', it.name || ' is not on sale #' || sale.no); end if;
            select max((s ->> 'unit_price')::numeric)::bigint into max_price from jsonb_array_elements(sale.input -> 'items') s
              where private.j_uuid(s, 'item_id') = it.id;
            if price > coalesce(max_price, 0) then
              perform private.fail('amount', 'The return price cannot be more than ' || private.rs(coalesce(max_price, 0)) || ', the price on sale #' || sale.no);
            end if;
            select coalesce(sum(l.qty), 0), coalesce(sum(l.debit), 0) into back_q, back_cost
              from public.entry_lines l join public.accounts acc on acc.id = l.account_id join public.entries r on r.id = l.entry_id
              where r.org_id = e.org_id and r.kind = 'sale_return' and r.deleted_at is null
                and private.sale_of(r.input) = sale.id and ((r.date, r.no) < (e.date, e.no) or r.id = e.id)
                and l.item_id = it.id and acc.role = 'inventory';
            if q > sold_q - back_q then perform private.fail('qty', 'Only ' || trim_scale(sold_q - back_q) || ' left to return from sale #' || sale.no); end if;
            if q > free_q then perform private.fail('qty', 'Only ' || trim_scale(greatest(free_q, 0)) || ' ' || it.name || ' sold and not yet returned'); end if;
            room := private.room_at(private.sale_prices(e, sale.id, it.id), it.id, price, back_rows);
            if q > room then perform private.fail('amount', 'Only ' || trim_scale(room) || ' ' || it.name || ' can still be returned at ' || private.rs(price) || ' from sale #' || sale.no); end if;
            cost := case when q = sold_q - back_q then sold_cost - back_cost else round(q * sold_cost / sold_q) end;
          end if;
          room := private.room_at(sold.prices, it.id, price, back_rows);
          if q > room then perform private.fail('amount', 'Only ' || trim_scale(room) || ' ' || it.name || ' can still be returned at ' || private.rs(price)); end if;
          -- Returns with and without the sale share one pool: together they never bring back more cost than was sold.
          cost := greatest(0, case when q = free_q then free_cost else least(cost, free_cost) end);
          back_rows := back_rows || jsonb_build_array(row);
          perform private.put(e, inv, null, it.id, q, cost, 0);
          perform private.put(e, cogs, null, null, null, 0, cost);
        elsif e.kind = 'purchase_return' then
          -- Goods go back at their average cost; a refund above or below that cost goes to cost of goods sold.
          -- Audit A2: goods that are not in stock cannot go back.
          select * into stock from private.stock_at(e.org_id, inv, it.id, e.date, e.no);
          if stock.qty < q then perform private.fail('stock', 'Only ' || trim_scale(greatest(stock.qty, 0)) || ' ' || it.name || ' in stock to return'); end if;
          cost := greatest(0, round(q * stock.value / stock.qty))::bigint;
          perform private.put(e, inv, null, it.id, -q, 0, cost);
          perform private.put(e, cogs, null, null, null, greatest(cost - value, 0), greatest(value - cost, 0));
        else
          perform private.put(e, inv, null, it.id, q, value, 0);
        end if;
      end loop;
    end if;
    if e.kind in ('purchase', 'purchase_return') and (not i ? 'items' or jsonb_array_length(i -> 'items') = 0) then perform private.fail('item', 'Choose an item'); end if;
    if e.kind in ('sale', 'sale_return') and i ? 'amount' then
      amount := private.j_int(i, 'amount', 1, 99999999999, 'Enter an amount');
      a := private.account_of(e.org_id, private.j_uuid(i, 'income_account_id'), 'income');
      if e.kind = 'sale' then perform private.put(e, a.id, null, null, null, 0, amount);
      else perform private.put(e, a.id, null, null, null, amount, 0); end if;
      total := total + amount;
    end if;
    if (e.kind in ('sale', 'sale_return') and total <= 0) or total > 99999999999 then perform private.fail('amount', 'Enter an amount'); end if;
    if person is not null then perform private.person_of(e.org_id, person, case when e.kind in ('sale', 'sale_return') then 'customer'::public.person_kind else 'supplier'::public.person_kind end); end if;
  elsif e.kind = 'stock_adjust' or (e.kind = 'opening' and i ? 'item_id') then
    it := private.item_of(e.org_id, private.j_uuid(i, 'item_id'));
    q := private.j_qty(i, 'qty', e.kind = 'stock_adjust');
    if e.kind = 'opening' then
      -- Opening stock is there once, even when two offline devices each entered it.
      select * into twin from public.entries r where r.org_id = e.org_id and r.kind = 'opening' and r.deleted_at is null and r.id <> e.id
        and r.item_ids && array[it.id] order by r.date, r.no limit 1;
      if twin.id is not null then perform private.fail('opening', it.name || ' already has opening stock, in entry #' || twin.no || '. Use Adjust stock to change the count'); end if;
    end if;
    if q > 0 then
      if i ? 'unit_cost' and i -> 'unit_cost' <> 'null'::jsonb then value := round(q * private.j_int(i, 'unit_cost', 0, 99999999999, 'Enter an amount'));
      elsif e.kind = 'opening' then perform private.fail('amount', 'Enter an amount');
      else value := round(private.unit_cost(e.org_id, it.id, e.date, e.no, e.id, q)); end if;
      perform private.put(e, inv, null, it.id, q, value, 0);
      perform private.put(e, private.role_acct(e.org_id, case when e.kind = 'opening' then 'capital'::public.account_role else 'cogs'::public.account_role end), null, null, null, 0, value);
    else
      -- Audit A3: stock cannot be adjusted below zero.
      select * into stock from private.stock_at(e.org_id, inv, it.id, e.date, e.no);
      if stock.qty < -q then perform private.fail('qty', 'Only ' || trim_scale(greatest(stock.qty, 0)) || ' ' || it.name || ' in stock'); end if;
      value := greatest(0, round(-q * stock.value / stock.qty))::bigint;
      perform private.put(e, cogs, null, null, null, value, 0);
      perform private.put(e, inv, null, it.id, q, 0, value);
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
        -- A monthly bill is recorded once per month, whichever device gets there first.
        if private.j_uuid(i, 'bill_id') is not null then
          if coalesce(i ->> 'bill_month', '') !~ '^\d{4}-(0[1-9]|1[0-2])$' then perform private.fail('month', 'Choose a month'); end if;
          select * into twin from public.entries r where r.org_id = e.org_id and r.kind = 'expense' and r.deleted_at is null and r.id <> e.id
            and private.j_uuid(r.input, 'bill_id') = private.j_uuid(i, 'bill_id') and r.input ->> 'bill_month' = i ->> 'bill_month' order by r.no limit 1;
          if twin.id is not null then perform private.fail('bill', 'This bill is already recorded for that month, in entry #' || twin.no); end if;
        end if;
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
  elsif e.kind = 'sale_return' then
    -- Refund, or reduce what the customer owes; anything beyond their dues is kept as their advance.
    if money is not null then perform private.put(e, money, null, null, null, 0, total);
    else
      if person is null then perform private.fail('person', 'Choose the customer, or cash or bank for a refund'); end if;
      perform private.person_of(e.org_id, person, 'customer');
      split := least(total, greatest(0, private.bal(e.org_id, private.role_acct(e.org_id, 'receivable'), person, e.date, e.no, e.id)));
      perform private.put(e, private.role_acct(e.org_id, 'receivable'), person, null, null, 0, split);
      perform private.put(e, private.role_acct(e.org_id, 'customer_advance'), person, null, null, 0, total - split);
    end if;
  elsif e.kind = 'purchase_return' then
    -- Refund, or reduce what we owe the supplier; anything beyond our dues becomes their advance to us.
    if money is not null then perform private.put(e, money, null, null, null, total, 0);
    else
      if person is null then perform private.fail('person', 'Choose the supplier, or cash or bank for a refund'); end if;
      perform private.person_of(e.org_id, person, 'supplier');
      split := least(total, greatest(0, -private.bal(e.org_id, private.role_acct(e.org_id, 'payable'), person, e.date, e.no, e.id)));
      perform private.put(e, private.role_acct(e.org_id, 'payable'), person, null, null, split, 0);
      perform private.put(e, private.role_acct(e.org_id, 'supplier_advance'), person, null, null, total - split, 0);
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

-- The same as before, with the size checked first and people checked from the changed entry on.
create or replace function public.post_entry(p_org uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
<<posting>>
declare id uuid; result jsonb; h text := md5(p::text); k public.entry_kind; d date; i jsonb; n bigint; new_person_ids uuid[];
begin
  perform private.begin_write(p_org);
  id := private.j_uuid(p, 'id'); result := private.replay(p_org, id, 'post_entry', h); if result is not null then return result; end if;
  perform private.check_size(p -> 'input');
  if not coalesce(p ->> 'kind', '') = any(enum_range(null::public.entry_kind)::text[]) or p ->> 'kind' = 'close' then perform private.fail('kind', 'Choose an entry type'); end if;
  if exists (select 1 from public.entries e where e.id = posting.id and e.org_id <> p_org) then perform private.fail('duplicate_id', 'Try again'); end if;
  k := (p ->> 'kind')::public.entry_kind; d := private.input_date(p); perform private.check_date(p_org, d);
  if char_length(coalesce(p ->> 'memo', '')) > 200 then perform private.fail('memo', 'Keep the note within 200 characters'); end if;
  if char_length(p ->> 'device_id') > 64 then perform private.fail('invalid', 'Keep the device name within 64 characters'); end if;
  i := coalesce(p -> 'input', '{}'); perform private.check_archived(p_org, i); perform private.check_person_refs(p_org, i); n := private.next_no(p_org); new_person_ids := private.refs(i, 'person_id');
  begin
  insert into public.entries (id, org_id, no, date, kind, memo, input, person_id, person_ids, item_ids, device_id)
  values (id, p_org, n, d, k, coalesce(p ->> 'memo', ''), i, private.j_uuid(i, 'person_id'), new_person_ids, private.refs(i, 'item_id'), p ->> 'device_id');
  exception when unique_violation then
    if exists (select 1 from public.entries e where e.id = posting.id) then perform private.fail('duplicate_id', 'Try again'); end if;
    raise;
  end;
  perform private.rebuild(p_org, d, n, new_person_ids, private.refs(i, 'item_id'), id);
  perform private.check_people(p_org, new_person_ids, d, n);
  return private.remember(p_org, id, 'post_entry', h, private.entry_json(id));
end $$;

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
  perform private.check_size(p -> 'input', e.input);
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
  perform private.check_people(p_org, persons, least(d, e.date), e.no);
  return private.remember(p_org, op, 'update_entry', h, private.entry_json(e.id));
end $$;

create or replace function public.delete_entry(p_org uuid, p_id uuid, p_version integer, p_op_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e public.entries; h text := md5(jsonb_build_array(p_id, p_version)::text); result jsonb;
begin
  perform private.begin_write(p_org); result := private.replay(p_org, p_op_id, 'delete_entry', h); if result is not null then return result; end if;
  perform private.require_owner(p_org);
  select * into e from public.entries where org_id = p_org and id = p_id;
  if e.id is null or e.deleted_at is not null then perform private.fail('not_found', 'This entry no longer exists'); end if;
  if e.kind = 'close' then perform private.fail('locked', 'Reopen the books to change a closing entry'); end if;
  if p_version is distinct from e.edit_version then perform private.fail('conflict', 'Changed on another device'); end if;
  perform private.check_date(p_org, e.date);
  update public.entries set edit_version = e.edit_version + 1, deleted_at = now() where id = e.id;
  delete from public.entry_lines where entry_id = e.id;
  perform private.rebuild(p_org, e.date, e.no, e.person_ids, e.item_ids, e.id);
  perform private.check_people(p_org, e.person_ids, e.date, e.no);
  return private.remember(p_org, p_op_id, 'delete_entry', h, private.entry_json(e.id));
end $$;

create or replace function public.restore_entry(p_org uuid, p_id uuid, p_op_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e public.entries; h text := md5(p_id::text); result jsonb;
begin
  perform private.begin_write(p_org); result := private.replay(p_org, p_op_id, 'restore_entry', h); if result is not null then return result; end if;
  perform private.require_owner(p_org);
  select * into e from public.entries where org_id = p_org and id = p_id;
  if e.id is null or e.deleted_at is null then perform private.fail('not_found', 'This deleted entry no longer exists'); end if;
  if e.kind = 'close' then perform private.fail('locked', 'Reopen the books to change a closing entry'); end if;
  perform private.check_date(p_org, e.date);
  update public.entries set edit_version = e.edit_version + 1, deleted_at = null where id = e.id;
  perform private.rebuild(p_org, e.date, e.no, e.person_ids, e.item_ids, e.id);
  perform private.check_people(p_org, e.person_ids, e.date, e.no);
  return private.remember(p_org, p_op_id, 'restore_entry', h, private.entry_json(e.id));
end $$;

-- The same as before, with a limit on the number of businesses.
create or replace function public.create_organization(p_name text, p_owner_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare org uuid; r record;
begin
  perform private.require_auth();
  perform private.text_field(jsonb_build_object('name', p_name), 'name', 80, true);
  perform private.text_field(jsonb_build_object('name', p_owner_name), 'name', 60, true);
  -- One at a time per person, so two requests at once cannot both be the fifth.
  perform pg_advisory_xact_lock(hashtextextended('create_organization ' || auth.uid(), 0));
  if (select count(*) from public.members m where m.user_id = auth.uid() and m.role = 'owner' and m.active) >= 5 then
    perform private.fail('too_many_businesses', 'You can have up to 5 businesses');
  end if;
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

-- Nothing calls these any more. item_state stays: the stock report uses it.
drop function private.issue_cost(public.entries, uuid, numeric);
drop function private.unit_cost(uuid, uuid, date, bigint, uuid);
drop function private.return_room(public.entries, uuid, bigint, jsonb, uuid);

revoke execute on all functions in schema private from public, anon, authenticated;
-- Existing RLS policies still need these two core helpers.
grant execute on function private.my_orgs(), private.mfa_ok() to authenticated;

-- ───────────────────────── one note per item and person, and the stop check

-- After its last line. The others are made when they are needed.
insert into private.positions
  select org_id, account_id, coalesce(item_id, person_id), max(date) + 1, 0,
      coalesce(sum(qty), 0), sum(debit::numeric - credit)
    from public.entry_lines where item_id is not null or person_id is not null group by 1, 2, 3;

do $$
declare wrong bigint; lines bigint; below bigint;
begin
  -- Every note against the running sum of its lines. The nightly backup checks the same (scripts/audit_v2_readonly.sql).
  select count(*) filter (where noted and (qty <> sum_qty or value <> sum_value)), count(*) filter (where not noted) into wrong, lines from (
    select noted, qty, value,
        sum(case when noted then 0 else qty end) over before sum_qty, sum(case when noted then 0 else value end) over before sum_value
      from (
        select true noted, org_id, account_id, subject, date, no, qty, value from private.positions
        union all
        select false, org_id, account_id, coalesce(item_id, person_id), date, entry_no, coalesce(qty, 0), debit::numeric - credit
          from public.entry_lines where item_id is not null or person_id is not null
      ) x window before as (partition by org_id, account_id, subject order by date, no, noted desc rows unbounded preceding)
  ) y;
  if wrong > 0 then raise exception 'Stopped: % noted positions differ from the sum of their lines. Nothing was changed', wrong; end if;
  if lines > 0 and not exists (select 1 from private.positions) then raise exception 'Stopped: no position was noted. Nothing was changed'; end if;
  -- A save no longer reads a person's past before the changed entry, so that past has to be right now.
  select count(*) into below from (
    select sum(sum(case when a.normal = 'dr' then l.debit::numeric - l.credit else l.credit::numeric - l.debit end))
        over (partition by l.org_id, l.account_id, l.person_id order by l.date, l.entry_no) balance
      from public.entry_lines l join public.accounts a on a.id = l.account_id and a.org_id = l.org_id
      where l.person_id is not null and a.control is not null group by l.org_id, l.account_id, l.person_id, l.date, l.entry_no
  ) x where balance < 0;
  if below > 0 then raise exception 'Stopped: a person''s balance is below zero on % earlier days. Nothing was changed', below; end if;
end $$;

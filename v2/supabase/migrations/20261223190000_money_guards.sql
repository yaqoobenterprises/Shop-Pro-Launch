-- Audit 23 Dec 2026, batch 1 (task v2/tasks/52-batch1-money-guards.md).
-- 1. Stock and return guards in private.derive (mirrored in src/engine/derive.ts, engine parity):
--    A2 a purchase return cannot send back more than is in stock;
--    A3 a stock adjustment cannot take stock below zero;
--    A4 a counter return (no sale) cannot bring back more than was sold and not yet returned;
--    A5 a return of a known sale goes to that sale's customer, at no more than the sale price.
-- 2. S2/A9 Deleting or restoring entries and closing or reopening books is for the owner only.
-- 3. A9 Reopening books is recorded in entry history (the closing entry's edit_version changes).

create or replace function private.derive(entry_id uuid, touch boolean) returns void
language plpgsql set search_path = '' as $$
declare
  e public.entries; i jsonb; row jsonb; it public.items; a public.accounts;
  old_hash text; total bigint := 0; amount bigint; value bigint; split bigint;
  person uuid; money uuid; other uuid; q numeric; side text; dr bigint; cr bigint;
  sale public.entries; sold_q numeric; sold_cost bigint; back_q numeric; back_cost bigint; cost bigint;
  on_hand numeric; max_price bigint;
begin
  select * into e from public.entries where id = entry_id;
  if e.kind = 'close' then return; end if;
  i := e.input; old_hash := private.lines_hash(e.id);
  delete from public.entry_lines where entry_lines.entry_id = e.id;
  if jsonb_typeof(i) is distinct from 'object' then perform private.fail('invalid', 'Check the entry details'); end if;
  person := private.j_uuid(i, 'person_id'); money := private.j_uuid(i, 'money_account_id');
  if money is not null then perform private.money_acct(e.org_id, money); end if;
  if e.kind in ('sale', 'purchase', 'sale_return', 'purchase_return') then
    if i ? 'items' then
      if jsonb_typeof(i -> 'items') is distinct from 'array' then perform private.fail('item', 'Choose an item'); end if;
      for row in select * from jsonb_array_elements(i -> 'items') loop
        it := private.item_of(e.org_id, private.j_uuid(row, 'item_id'));
        q := private.j_qty(row, 'qty', false);
        value := round(q * private.j_int(row, case when e.kind in ('sale', 'sale_return') then 'unit_price' else 'unit_cost' end, 0, 99999999999, 'Enter an amount'));
        total := total + value;
        if total > 99999999999 then perform private.fail('amount', 'Enter an amount'); end if;
        if e.kind = 'sale' then
          perform private.account_of(e.org_id, it.income_account_id, 'income');
          perform private.put(e, it.income_account_id, null, null, null, 0, value);
          -- Audit F-001: never sell stock that is not there; its cost would be a guess.
          if (select s.qty from private.item_state(e.org_id, it.id, e.date, e.no, e.id) s) < q then
            perform private.fail('stock', 'Not enough ' || it.name || ' in stock');
          end if;
          value := private.issue_cost(e, it.id, q);
          perform private.put(e, private.role_acct(e.org_id, 'cogs'), null, null, null, value, 0);
          perform private.put(e, private.role_acct(e.org_id, 'inventory'), null, it.id, -q, 0, value);
        elsif e.kind = 'sale_return' then
          -- Goods come back: sales go down by the price, stock comes back at its average cost.
          perform private.account_of(e.org_id, it.income_account_id, 'income');
          perform private.put(e, it.income_account_id, null, null, null, value, 0);
          if private.j_uuid(i, 'sale_id') is null then
            -- Audit A4: a counter return can only bring back what was sold and not yet returned.
            select -coalesce(sum(l.qty), 0) into sold_q
              from public.entry_lines l join public.accounts acc on acc.id = l.account_id join public.entries r on r.id = l.entry_id
              where l.org_id = e.org_id and l.item_id = it.id and acc.role = 'inventory' and r.kind in ('sale', 'sale_return')
                and ((l.date, l.entry_no) < (e.date, e.no) or l.entry_id = e.id);
            if q > sold_q then perform private.fail('qty', 'Only ' || trim_scale(greatest(sold_q, 0)) || ' ' || it.name || ' sold and not yet returned'); end if;
            cost := round(private.unit_cost(e.org_id, it.id, e.date, e.no, e.id, q));
          else
            -- Audit F-001: a return of a known sale takes back exactly that sale's cost, so a full
            -- return leaves profit and stock value as they were before the sale. Earlier returns of the
            -- same sale count first; the last unit returned carries the rounding remainder.
            select * into sale from public.entries where org_id = e.org_id and id = private.j_uuid(i, 'sale_id');
            if sale.id is null or sale.kind <> 'sale' then perform private.fail('sale', 'Choose the original sale'); end if;
            if sale.deleted_at is not null then perform private.fail('sale', 'Sale #' || sale.no || ' has returns. Delete them first'); end if;
            if (sale.date, sale.no) > (e.date, e.no) then perform private.fail('sale', 'The return must be on or after the sale date'); end if;
            select -coalesce(sum(l.qty), 0), coalesce(sum(l.credit), 0) into sold_q, sold_cost
              from public.entry_lines l join public.accounts acc on acc.id = l.account_id
              where l.entry_id = sale.id and l.item_id = it.id and acc.role = 'inventory';
            if sold_q <= 0 then perform private.fail('item', it.name || ' is not on sale #' || sale.no); end if;
            -- Audit A5: the return belongs to the sale's customer and cannot pay back more than the sale price.
            if private.j_uuid(sale.input, 'person_id') is distinct from person then
              perform private.fail('person', case when private.j_uuid(sale.input, 'person_id') is null
                then 'Sale #' || sale.no || ' was a cash sale. Refund it from cash or bank'
                else 'This return must go to the customer on sale #' || sale.no end);
            end if;
            select max((s ->> 'unit_price')::numeric)::bigint into max_price from jsonb_array_elements(sale.input -> 'items') s
              where s ->> 'item_id' = it.id::text;
            if private.j_int(row, 'unit_price', 0, 99999999999, 'Enter an amount') > coalesce(max_price, 0) then
              perform private.fail('amount', 'The return price cannot be more than ' || private.rs(coalesce(max_price, 0)) || ', the price on sale #' || sale.no);
            end if;
            select coalesce(sum(l.qty), 0), coalesce(sum(l.debit), 0) into back_q, back_cost
              from public.entry_lines l join public.accounts acc on acc.id = l.account_id join public.entries r on r.id = l.entry_id
              where r.org_id = e.org_id and r.kind = 'sale_return' and r.deleted_at is null and r.id <> e.id
                and private.j_uuid(r.input, 'sale_id') = sale.id and (r.date, r.no) < (e.date, e.no)
                and l.item_id = it.id and acc.role = 'inventory';
            if q > sold_q - back_q then perform private.fail('qty', 'Only ' || trim_scale(sold_q - back_q) || ' left to return from sale #' || sale.no); end if;
            cost := case when q = sold_q - back_q then sold_cost - back_cost else round(q * sold_cost / sold_q) end;
          end if;
          perform private.put(e, private.role_acct(e.org_id, 'inventory'), null, it.id, q, cost, 0);
          perform private.put(e, private.role_acct(e.org_id, 'cogs'), null, null, null, 0, cost);
        elsif e.kind = 'purchase_return' then
          -- Goods go back at their average cost; a refund above or below that cost goes to cost of goods sold.
          -- Audit A2: goods that are not in stock cannot go back.
          select s.qty into on_hand from private.item_state(e.org_id, it.id, e.date, e.no, e.id) s;
          if on_hand < q then perform private.fail('stock', 'Only ' || trim_scale(greatest(on_hand, 0)) || ' ' || it.name || ' in stock to return'); end if;
          cost := private.issue_cost(e, it.id, q);
          perform private.put(e, private.role_acct(e.org_id, 'inventory'), null, it.id, -q, 0, cost);
          perform private.put(e, private.role_acct(e.org_id, 'cogs'), null, null, null, greatest(cost - value, 0), greatest(value - cost, 0));
        else
          perform private.put(e, private.role_acct(e.org_id, 'inventory'), null, it.id, q, value, 0);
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
    if q > 0 then
      if i ? 'unit_cost' and i -> 'unit_cost' <> 'null'::jsonb then value := round(q * private.j_int(i, 'unit_cost', 0, 99999999999, 'Enter an amount'));
      elsif e.kind = 'opening' then perform private.fail('amount', 'Enter an amount');
      else value := round(private.unit_cost(e.org_id, it.id, e.date, e.no, e.id, q)); end if;
      perform private.put(e, private.role_acct(e.org_id, 'inventory'), null, it.id, q, value, 0);
      perform private.put(e, private.role_acct(e.org_id, case when e.kind = 'opening' then 'capital'::public.account_role else 'cogs'::public.account_role end), null, null, null, 0, value);
    else
      -- Audit A3: stock cannot be adjusted below zero.
      select s.qty into on_hand from private.item_state(e.org_id, it.id, e.date, e.no, e.id) s;
      if on_hand < -q then perform private.fail('qty', 'Only ' || trim_scale(greatest(on_hand, 0)) || ' ' || it.name || ' in stock'); end if;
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

revoke execute on function private.derive(uuid,boolean) from public, anon, authenticated;

create function private.require_owner(org uuid) returns void
language plpgsql stable set search_path = '' as $$
begin
  if not exists (select 1 from public.members where org_id = org and user_id = auth.uid() and active and role = 'owner')
    then perform private.fail('forbidden', 'Only the owner can do this'); end if;
end $$;
revoke execute on function private.require_owner(uuid) from public, anon, authenticated;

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
  perform private.check_people(p_org, e.person_ids);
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
  perform private.check_people(p_org, e.person_ids);
  return private.remember(p_org, p_op_id, 'restore_entry', h, private.entry_json(e.id));
end $$;

create or replace function public.close_books(p_org uuid, p_through date, p_op_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e public.entries; r record; net numeric := 0; remaining numeric; chunk bigint;
  result jsonb; h text := md5(coalesce(p_through::text, 'null'));
begin
  perform private.begin_write(p_org); result := private.replay(p_org, p_op_id, 'close_books', h); if result is not null then return result; end if;
  perform private.require_owner(p_org);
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

create or replace function public.reopen_books(p_org uuid, p_op_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.closings; result jsonb;
begin
  perform private.begin_write(p_org); result := private.replay(p_org, p_op_id, 'reopen_books', 'reopen'); if result is not null then return result; end if;
  perform private.require_owner(p_org);
  select * into c from public.closings where org_id = p_org order by through desc limit 1;
  if c.id is null then perform private.fail('not_closed', 'Books are not closed'); end if;
  -- A9: changing edit_version records the reopen (who and when) in entry history as a delete of the closing entry.
  update public.entries set edit_version = edit_version + 1, deleted_at = now() where id = c.entry_id;
  delete from public.entry_lines where entry_id = c.entry_id;
  delete from public.closings where id = c.id;
  update public.organizations set lock_date = (select max(through) from public.closings where org_id = p_org) where id = p_org;
  return private.remember(p_org, p_op_id, 'reopen_books', 'reopen', private.entry_json(c.entry_id));
end $$;

revoke execute on function public.delete_entry(uuid,uuid,integer,uuid), public.restore_entry(uuid,uuid,uuid),
  public.close_books(uuid,date,uuid), public.reopen_books(uuid,uuid) from public, anon;
grant execute on function public.delete_entry(uuid,uuid,integer,uuid), public.restore_entry(uuid,uuid,uuid),
  public.close_books(uuid,date,uuid), public.reopen_books(uuid,uuid) to authenticated;

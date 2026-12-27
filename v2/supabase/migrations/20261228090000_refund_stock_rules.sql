-- Release 2 of the 27 Dec 2026 review plan: refund and stock rules (task v2/tasks/55-refund-stock-rules.md).
-- private.derive is mirrored in src/engine/derive.ts (engine parity). No table or row changes.
-- 1. A unit goes back at a price it was sold at. One sold for Rs 900 and one for Rs 600 pay back Rs 1,500
--    together, never Rs 1,800, with or without the sale, however many returns it takes.
-- 2. Together the returns of a sale never pay back more than its bill, to the paisa.
-- 3. A return without the sale takes back the average cost of the units sold and not yet returned,
--    not the average of the stock on hand, so profit goes back to where it was.
-- 4. An item has one opening stock, even when two offline devices each entered one.
-- 5. Saving a person or an item can carry the version the form opened with; a newer one is not overwritten.

-- Units that can still come back at a price: at every price level, no more units come back at that price or
-- above than were sold at it or above. p_rows are the earlier rows of the same return; p_sale limits it to one sale.
create function private.return_room(e public.entries, p_item uuid, p_price bigint, p_rows jsonb, p_sale uuid) returns numeric
language sql stable set search_path = '' as $$
  with moved as (
    select r.kind = 'sale' as sold, private.j_qty(s, 'qty', false) as qty, (s ->> 'unit_price')::numeric as price
      from public.entries r cross join lateral jsonb_array_elements(r.input -> 'items') s
      where r.org_id = e.org_id and r.kind in ('sale', 'sale_return') and r.deleted_at is null and r.item_ids && array[p_item]
        and r.id <> e.id and (r.date, r.no) < (e.date, e.no) and private.j_uuid(s, 'item_id') = p_item
        and (p_sale is null or r.id = p_sale or private.j_uuid(r.input, 'sale_id') = p_sale)
    union all
    select false, private.j_qty(s, 'qty', false), (s ->> 'unit_price')::numeric
      from jsonb_array_elements(p_rows) s where private.j_uuid(s, 'item_id') = p_item
  ), levels as (select p_price::numeric as price union select price from moved where not sold and price < p_price)
  select greatest(0, min((select coalesce(sum(case when m.sold then m.qty else -m.qty end), 0) from moved m where m.price >= levels.price))) from levels
$$;
revoke execute on function private.return_room(public.entries,uuid,bigint,jsonb,uuid) from public, anon, authenticated;

create or replace function private.derive(entry_id uuid, touch boolean) returns void
language plpgsql set search_path = '' as $$
declare
  e public.entries; i jsonb; row jsonb; it public.items; a public.accounts;
  old_hash text; total bigint := 0; amount bigint; value bigint; split bigint;
  person uuid; money uuid; other uuid; q numeric; side text; dr bigint; cr bigint;
  sale public.entries; sold_q numeric; sold_cost bigint; back_q numeric; back_cost bigint; cost bigint;
  on_hand numeric; max_price bigint; free_q numeric; twin public.entries;
  price bigint; room numeric; bill_left bigint; free_cost bigint; back_rows jsonb := '[]';
begin
  select * into e from public.entries where id = entry_id;
  if e.kind = 'close' then return; end if;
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
          and (r.date, r.no) < (e.date, e.no) and private.j_uuid(r.input, 'sale_id') = sale.id;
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
          if (select s.qty from private.item_state(e.org_id, it.id, e.date, e.no, e.id) s) < q then
            perform private.fail('stock', 'Not enough ' || it.name || ' in stock');
          end if;
          value := private.issue_cost(e, it.id, q);
          perform private.put(e, private.role_acct(e.org_id, 'cogs'), null, null, null, value, 0);
          perform private.put(e, private.role_acct(e.org_id, 'inventory'), null, it.id, -q, 0, value);
        elsif e.kind = 'sale_return' then
          -- Goods come back: sales go down by the price, stock comes back at what it cost when it was sold.
          perform private.account_of(e.org_id, it.income_account_id, 'income');
          perform private.put(e, it.income_account_id, null, null, null, value, 0);
          price := private.j_int(row, 'unit_price', 0, 99999999999, 'Enter an amount');
          -- Audit A4: no return can bring back more than was sold and not yet returned, counting counter
          -- returns, returns of a known sale and the earlier rows of this entry together.
          select -coalesce(sum(l.qty), 0), coalesce(sum(l.credit - l.debit), 0) into free_q, free_cost
            from public.entry_lines l join public.accounts acc on acc.id = l.account_id join public.entries r on r.id = l.entry_id
            where l.org_id = e.org_id and l.item_id = it.id and acc.role = 'inventory' and r.kind in ('sale', 'sale_return')
              and ((l.date, l.entry_no) < (e.date, e.no) or l.entry_id = e.id);
          if sale.id is null then
            if q > free_q then perform private.fail('qty', 'Only ' || trim_scale(greatest(free_q, 0)) || ' ' || it.name || ' sold and not yet returned'); end if;
            -- Without the sale, the most it was ever sold for is the most that can be paid back.
            select max((s ->> 'unit_price')::numeric)::bigint into max_price
              from public.entries r cross join lateral jsonb_array_elements(r.input -> 'items') s
              where r.org_id = e.org_id and r.kind = 'sale' and r.deleted_at is null and r.item_ids && array[it.id]
                and (r.date, r.no) < (e.date, e.no) and private.j_uuid(s, 'item_id') = it.id;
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
                and private.j_uuid(r.input, 'sale_id') = sale.id and ((r.date, r.no) < (e.date, e.no) or r.id = e.id)
                and l.item_id = it.id and acc.role = 'inventory';
            if q > sold_q - back_q then perform private.fail('qty', 'Only ' || trim_scale(sold_q - back_q) || ' left to return from sale #' || sale.no); end if;
            if q > free_q then perform private.fail('qty', 'Only ' || trim_scale(greatest(free_q, 0)) || ' ' || it.name || ' sold and not yet returned'); end if;
            room := private.return_room(e, it.id, price, back_rows, sale.id);
            if q > room then perform private.fail('amount', 'Only ' || trim_scale(room) || ' ' || it.name || ' can still be returned at ' || private.rs(price) || ' from sale #' || sale.no); end if;
            cost := case when q = sold_q - back_q then sold_cost - back_cost else round(q * sold_cost / sold_q) end;
          end if;
          room := private.return_room(e, it.id, price, back_rows, null);
          if q > room then perform private.fail('amount', 'Only ' || trim_scale(room) || ' ' || it.name || ' can still be returned at ' || private.rs(price)); end if;
          -- Returns with and without the sale share one pool: together they never bring back more cost than was sold.
          cost := greatest(0, case when q = free_q then free_cost else least(cost, free_cost) end);
          back_rows := back_rows || jsonb_build_array(row);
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

revoke execute on function private.derive(uuid,boolean) from public, anon, authenticated;

create or replace function public.save_person(p_org uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare old public.people; v public.people; j jsonb; result jsonb; op uuid; h text := md5(p::text);
begin
  perform private.begin_write(p_org); op := private.j_uuid(p, 'op_id');
  if op is not null then result := private.replay(p_org, op, 'save_person', h); if result is not null then return result; end if; end if;
  select * into old from public.people where org_id = p_org and id = private.j_uuid(p, 'id');
  -- The form says which version it opened with. Someone else's newer change is shown first, not overwritten.
  if old.id is not null and p ? 'version' and private.j_int(p, 'version', 1, 2147483647, 'Choose a version') <> old.version
    then perform private.fail('conflict', old.name || ' was changed on another device'); end if;
  j := coalesce(to_jsonb(old), '{}') || p;
  v.id := private.j_uuid(p, 'id'); if v.id is null then perform private.fail('invalid', 'Choose a person ID'); end if;
  v.name := private.text_field(j, 'name', 60, true);
  if not coalesce(j ->> 'kind', '') = any(enum_range(null::public.person_kind)::text[]) then perform private.fail('person', 'Choose a person type'); end if;
  v.kind := (j ->> 'kind')::public.person_kind;
  if old.id is not null and old.kind <> v.kind and (exists (select 1 from public.entry_lines where org_id = p_org and person_id = v.id)
    or exists (select 1 from public.entries where org_id = p_org and deleted_at is null and person_ids @> array[v.id]))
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

create or replace function public.save_item(p_org uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare old public.items; v public.items; j jsonb; result jsonb; op uuid; h text := md5(p::text);
begin
  perform private.begin_write(p_org); op := private.j_uuid(p, 'op_id');
  if op is not null then result := private.replay(p_org, op, 'save_item', h); if result is not null then return result; end if; end if;
  select * into old from public.items where org_id = p_org and id = private.j_uuid(p, 'id');
  -- The form says which version it opened with. Someone else's newer change is shown first, not overwritten.
  if old.id is not null and p ? 'version' and private.j_int(p, 'version', 1, 2147483647, 'Choose a version') <> old.version
    then perform private.fail('conflict', old.name || ' was changed on another device'); end if;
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

revoke execute on function public.save_person(uuid,jsonb), public.save_item(uuid,jsonb) from public, anon;
grant execute on function public.save_person(uuid,jsonb), public.save_item(uuid,jsonb) to authenticated;

-- Review 26 Dec 2026, batch 2 (task v2/tasks/53-batch2-guards.md). One function changes: private.derive,
-- mirrored in src/engine/derive.ts (engine parity). No table or row changes.
-- 1. A return of a known sale counts the earlier rows of the same entry, so one item on two rows
--    cannot come back twice.
-- 2. A return of a known sale also counts counter returns, so goods brought back without the sale
--    cannot come back again with it.
-- 3. A counter return by item pays back at most the highest price the item was sold for.
-- 4. A monthly bill can be recorded once per month, even from two offline devices.
-- 5. A purchase row can carry the amount paid for the whole row.

create or replace function private.derive(entry_id uuid, touch boolean) returns void
language plpgsql set search_path = '' as $$
declare
  e public.entries; i jsonb; row jsonb; it public.items; a public.accounts;
  old_hash text; total bigint := 0; amount bigint; value bigint; split bigint;
  person uuid; money uuid; other uuid; q numeric; side text; dr bigint; cr bigint;
  sale public.entries; sold_q numeric; sold_cost bigint; back_q numeric; back_cost bigint; cost bigint;
  on_hand numeric; max_price bigint; free_q numeric; twin public.entries;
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
        -- Goods bought for one price (12 for Rs 1,000) carry that price as the row's amount, because the
        -- cost of one does not always come out in whole paisa. The amount wins over unit_cost.
        if e.kind in ('purchase', 'purchase_return') and row ? 'amount' then value := private.j_int(row, 'amount', 0, 99999999999, 'Enter an amount');
        else value := round(q * private.j_int(row, case when e.kind in ('sale', 'sale_return') then 'unit_price' else 'unit_cost' end, 0, 99999999999, 'Enter an amount')); end if;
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
          -- Audit A4: no return can bring back more than was sold and not yet returned, counting counter
          -- returns, returns of a known sale and the earlier rows of this entry together.
          select -coalesce(sum(l.qty), 0) into free_q
            from public.entry_lines l join public.accounts acc on acc.id = l.account_id join public.entries r on r.id = l.entry_id
            where l.org_id = e.org_id and l.item_id = it.id and acc.role = 'inventory' and r.kind in ('sale', 'sale_return')
              and ((l.date, l.entry_no) < (e.date, e.no) or l.entry_id = e.id);
          if private.j_uuid(i, 'sale_id') is null then
            if q > free_q then perform private.fail('qty', 'Only ' || trim_scale(greatest(free_q, 0)) || ' ' || it.name || ' sold and not yet returned'); end if;
            -- Without the sale, the most it was ever sold for is the most that can be paid back.
            select max((s ->> 'unit_price')::numeric)::bigint into max_price
              from public.entries r cross join lateral jsonb_array_elements(r.input -> 'items') s
              where r.org_id = e.org_id and r.kind = 'sale' and r.deleted_at is null and r.item_ids && array[it.id]
                and (r.date, r.no) < (e.date, e.no) and private.j_uuid(s, 'item_id') = it.id;
            if private.j_int(row, 'unit_price', 0, 99999999999, 'Enter an amount') > coalesce(max_price, 0) then
              perform private.fail('amount', 'The return price cannot be more than ' || private.rs(coalesce(max_price, 0)) || ', the highest price ' || it.name || ' was sold for');
            end if;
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
              where private.j_uuid(s, 'item_id') = it.id;
            if private.j_int(row, 'unit_price', 0, 99999999999, 'Enter an amount') > coalesce(max_price, 0) then
              perform private.fail('amount', 'The return price cannot be more than ' || private.rs(coalesce(max_price, 0)) || ', the price on sale #' || sale.no);
            end if;
            select coalesce(sum(l.qty), 0), coalesce(sum(l.debit), 0) into back_q, back_cost
              from public.entry_lines l join public.accounts acc on acc.id = l.account_id join public.entries r on r.id = l.entry_id
              where r.org_id = e.org_id and r.kind = 'sale_return' and r.deleted_at is null
                and private.j_uuid(r.input, 'sale_id') = sale.id and ((r.date, r.no) < (e.date, e.no) or r.id = e.id)
                and l.item_id = it.id and acc.role = 'inventory';
            if q > sold_q - back_q then perform private.fail('qty', 'Only ' || trim_scale(sold_q - back_q) || ' left to return from sale #' || sale.no); end if;
            if q > free_q then perform private.fail('qty', 'Only ' || trim_scale(greatest(free_q, 0)) || ' ' || it.name || ' sold and not yet returned'); end if;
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

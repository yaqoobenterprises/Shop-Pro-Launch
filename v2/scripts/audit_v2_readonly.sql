-- Aggregate-only audit. Run as the database owner so RLS cannot hide damage.
-- All violation counters must be zero; row_counts is informational.
-- The notes of 20270102090000_fast_books.sql are counted and compared with the running sums of what they stand for, in
-- one pass. Their queries are texts, so this file also runs on a database or a backup from before that migration.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
WITH entry_totals AS (
  SELECT e.id, coalesce(sum(l.debit::numeric), 0) AS debit,
    coalesce(sum(l.credit::numeric), 0) AS credit
  FROM public.entries e LEFT JOIN public.entry_lines l ON l.entry_id = e.id
  GROUP BY e.id
), notes(name, present, rows_sql, wrong_sql) AS (VALUES
  ('private.positions', to_regclass('private.positions') IS NOT NULL, 'SELECT count(*) AS n FROM private.positions', $check$
    SELECT count(*) AS n FROM (
      SELECT noted, qty, value, sum(CASE WHEN noted THEN 0 ELSE qty END) OVER upto AS sum_qty,
          sum(CASE WHEN noted THEN 0 ELSE value END) OVER upto AS sum_value
        FROM (
          SELECT true AS noted, org_id, account_id, subject, date, no, qty, value FROM private.positions
          UNION ALL SELECT false, org_id, account_id, coalesce(item_id, person_id), date, entry_no, coalesce(qty, 0), debit::numeric - credit
            FROM public.entry_lines WHERE item_id IS NOT NULL OR person_id IS NOT NULL
        ) x WINDOW upto AS (PARTITION BY org_id, account_id, subject ORDER BY date, no, noted DESC ROWS UNBOUNDED PRECEDING)
    ) y WHERE noted AND (qty <> sum_qty OR value <> sum_value)$check$),
  ('private.sold_positions', to_regclass('private.sold_positions') IS NOT NULL, 'SELECT count(*) AS n FROM private.sold_positions', $check$
    WITH moved AS ( -- what was typed, per price
      SELECT e.org_id, (i ->> 'item_id')::uuid AS item_id, e.date, e.no, (i ->> 'unit_price')::numeric AS price,
          CASE WHEN e.kind = 'sale' THEN (i ->> 'qty')::numeric ELSE 0 END AS sold,
          CASE WHEN e.kind = 'sale' THEN 0 ELSE (i ->> 'qty')::numeric END AS back
        FROM public.entries e CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(e.input -> 'items') = 'array' THEN e.input -> 'items' ELSE '[]' END) i
        WHERE e.kind IN ('sale', 'sale_return') AND e.deleted_at IS NULL
    ), noted AS (
      SELECT s.org_id, s.item_id, s.date, s.no, k.key::numeric AS price, (k.value ->> 0)::numeric AS sold, (k.value ->> 1)::numeric AS back
        FROM private.sold_positions s CROSS JOIN LATERAL jsonb_each(s.prices) k
    ), totals AS (
      SELECT org_id, item_id, date, no, coalesce(sum(sold), 0) AS sold, coalesce(sum(back), 0) AS back,
          max(price) FILTER (WHERE sold > 0) AS max_price FROM noted GROUP BY 1, 2, 3, 4
    )
    SELECT (SELECT count(*) FROM ( -- each price
        SELECT note, sold, back, sum(CASE WHEN note THEN 0 ELSE sold END) OVER upto AS s, sum(CASE WHEN note THEN 0 ELSE back END) OVER upto AS b
          FROM (SELECT true AS note, * FROM noted UNION ALL SELECT false, * FROM moved) x
          WINDOW upto AS (PARTITION BY org_id, item_id, price ORDER BY date, no, note DESC ROWS UNBOUNDED PRECEDING)
      ) y WHERE note AND (sold <> s OR back <> b))
    + (SELECT count(*) FROM ( -- all prices together, so none is missing, with the quantity and cost of the lines
        SELECT note, qty, cost, sold, back, top, max_price, sum(CASE WHEN note THEN 0 ELSE sold END) OVER upto AS s,
            sum(CASE WHEN note THEN 0 ELSE back END) OVER upto AS b, sum(CASE WHEN note THEN 0 ELSE qty END) OVER upto AS q,
            sum(CASE WHEN note THEN 0 ELSE cost END) OVER upto AS c
          FROM (
            SELECT true AS note, p.org_id, p.item_id, p.date, p.no, p.qty, p.cost, coalesce(t.sold, 0) AS sold, coalesce(t.back, 0) AS back,
                t.max_price AS top, p.max_price
              FROM private.sold_positions p LEFT JOIN totals t USING (org_id, item_id, date, no)
            UNION ALL SELECT false, org_id, item_id, date, no, 0, 0, sold, back, NULL, NULL FROM moved
            UNION ALL SELECT false, l.org_id, l.item_id, l.date, l.entry_no, -l.qty, l.credit::numeric - l.debit, 0, 0, NULL, NULL
              FROM public.entry_lines l JOIN public.entries e ON e.id = l.entry_id
              WHERE l.item_id IS NOT NULL AND e.kind IN ('sale', 'sale_return')
          ) x WINDOW upto AS (PARTITION BY org_id, item_id ORDER BY date, no, note DESC ROWS UNBOUNDED PRECEDING)
      ) y WHERE note AND (sold <> s OR back <> b OR qty <> q OR cost <> c OR top IS DISTINCT FROM max_price)) AS n$check$)
), inventory AS (
  SELECT 'public.organizations' AS name, count(*) AS n FROM public.organizations
  UNION ALL SELECT 'public.members', count(*) FROM public.members
  UNION ALL SELECT 'public.profiles', count(*) FROM public.profiles
  UNION ALL SELECT 'public.accounts', count(*) FROM public.accounts
  UNION ALL SELECT 'public.people', count(*) FROM public.people
  UNION ALL SELECT 'public.items', count(*) FROM public.items
  UNION ALL SELECT 'public.bills', count(*) FROM public.bills
  UNION ALL SELECT 'public.entries', count(*) FROM public.entries
  UNION ALL SELECT 'public.entry_lines', count(*) FROM public.entry_lines
  UNION ALL SELECT 'public.entry_history', count(*) FROM public.entry_history
  UNION ALL SELECT 'public.closings', count(*) FROM public.closings
  UNION ALL SELECT 'public.sync_changes', count(*) FROM public.sync_changes
  UNION ALL SELECT 'private.counters', count(*) FROM private.counters
  UNION ALL SELECT 'private.requests', count(*) FROM private.requests
  UNION ALL SELECT 'private.profile_requests', count(*) FROM private.profile_requests
  UNION ALL SELECT name, (xpath('//n/text()', query_to_xml(rows_sql, false, false, '')))[1]::text::bigint FROM notes WHERE present
)
SELECT jsonb_build_object(
  'unbalanced_entries', (SELECT count(*) FROM entry_totals WHERE debit <> credit),
  'unequal_total_debits_credits', (SELECT CASE
    WHEN coalesce(sum(debit::numeric), 0) = coalesce(sum(credit::numeric), 0) THEN 0 ELSE 1 END
    FROM public.entry_lines),
  'orphan_lines', (SELECT count(*) FROM public.entry_lines l
    LEFT JOIN public.entries e ON e.id = l.entry_id WHERE e.id IS NULL),
  'cross_org_entry_rows', (
    SELECT (SELECT count(*) FROM public.entry_lines l JOIN public.entries e ON e.id = l.entry_id
      WHERE l.org_id IS DISTINCT FROM e.org_id)
    + (SELECT count(*) FROM public.closings c JOIN public.entries e ON e.id = c.entry_id
      WHERE c.org_id IS DISTINCT FROM e.org_id)
  ),
  'public_tables_without_rls', (SELECT count(*) FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity),
  'wrong_noted_positions', (SELECT coalesce(sum((xpath('//n/text()', query_to_xml(wrong_sql, false, false, '')))[1]::text::bigint), 0)
    FROM notes WHERE present),
  'row_counts', (SELECT jsonb_object_agg(name, n ORDER BY name) FROM inventory)
) AS audit_counts;
ROLLBACK;

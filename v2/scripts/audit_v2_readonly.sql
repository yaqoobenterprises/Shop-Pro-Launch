-- Aggregate-only audit. Run as the database owner so RLS cannot hide damage.
-- All violation counters must be zero; row_counts is informational.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
WITH entry_totals AS (
  SELECT e.id, coalesce(sum(l.debit::numeric), 0) AS debit,
    coalesce(sum(l.credit::numeric), 0) AS credit
  FROM public.entries e LEFT JOIN public.entry_lines l ON l.entry_id = e.id
  GROUP BY e.id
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
  'row_counts', (SELECT jsonb_object_agg(name, n ORDER BY name) FROM inventory)
) AS audit_counts;
ROLLBACK;

-- Aggregate-only production diagnostics. No business values or identities are returned.
-- Run using an authorized administrative connection. Review before execution.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
SELECT jsonb_build_object(
  'public_tables_without_rls', (
    SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity
  ),
  'account_balance_mismatches', (
    SELECT count(*) FROM public.payment_accounts a
    LEFT JOIN (
      SELECT account_id, SUM(amount_paisa) AS total
      FROM public.account_ledger_entries GROUP BY account_id
    ) e ON e.account_id = a.id
    WHERE a.balance_paisa IS DISTINCT FROM COALESCE(e.total, 0)
  ),
  'cross_shop_transaction_refs', (
    SELECT count(*) FROM public.transactions t
    JOIN public.payment_accounts a ON a.id = t.account_id
    WHERE t.organization_id IS DISTINCT FROM a.organization_id
  ),
  'unsafe_transaction_amounts', (
    SELECT count(*) FROM public.transactions WHERE amount_paisa > 9007199254740991
  ),
  'unsafe_account_balances', (
    SELECT count(*) FROM public.payment_accounts WHERE abs(balance_paisa::numeric) > 9007199254740991
  ),
  'membership_role_disagreements', (
    SELECT count(*) FROM public.organization_members o
    JOIN public.shop_members s ON s.user_id = o.user_id AND s.organization_id = o.organization_id
    WHERE o.role::text IS DISTINCT FROM s.role::text
  ),
  'inactive_profile_active_membership', (
    SELECT count(*) FROM public.profiles p
    JOIN public.organization_members o ON o.user_id = p.id AND o.organization_id = p.organization_id
    WHERE p.is_active = false AND o.is_active = true
  )
) AS audit_counts;
ROLLBACK;

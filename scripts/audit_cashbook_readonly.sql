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
  'malformed_transfer_pairs', (
    SELECT count(*) FROM (
      SELECT t.id FROM public.account_transfers t
      LEFT JOIN public.account_ledger_entries l ON l.transfer_id=t.id
      GROUP BY t.id,t.organization_id,t.from_account_id,t.to_account_id,t.amount
      HAVING count(l.id)<>2 OR coalesce(sum(l.amount_paisa),0)<>0
        OR count(*) FILTER (WHERE l.organization_id=t.organization_id AND l.account_id=t.from_account_id
          AND l.entry_type='TRANSFER_OUT' AND l.amount_paisa=-(t.amount*100))<>1
        OR count(*) FILTER (WHERE l.organization_id=t.organization_id AND l.account_id=t.to_account_id
          AND l.entry_type='TRANSFER_IN' AND l.amount_paisa=t.amount*100)<>1
    ) invalid
  ),
  'cross_shop_movement_accounts', (
    SELECT count(*) FROM public.account_ledger_entries l
    JOIN public.payment_accounts a ON a.id=l.account_id
    WHERE l.organization_id IS DISTINCT FROM a.organization_id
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
  ),
  'active_profiles_missing_selected_membership', (
    SELECT count(*) FROM public.profiles p WHERE p.is_active IS TRUE AND NOT EXISTS (
      SELECT 1 FROM public.organization_members m
      WHERE m.user_id=p.id AND m.organization_id=p.organization_id AND m.is_active IS TRUE
    )
  ),
  'stock_quantity_or_value_mismatches', (
    SELECT count(*) FROM public.inventory_items i
    LEFT JOIN (
      SELECT organization_id,item_id,sum(quantity_change) AS quantity,sum(value_change_paisa) AS value
      FROM public.inventory_movements GROUP BY organization_id,item_id
    ) m ON m.organization_id=i.organization_id AND m.item_id=i.id
    WHERE i.kind='stock' AND (i.quantity IS DISTINCT FROM coalesce(m.quantity,0)
      OR i.value_paisa IS DISTINCT FROM coalesce(m.value,0))
  ),
  'party_payment_overallocations', (
    SELECT count(*) FROM public.party_payments p JOIN (
      SELECT organization_id,payment_id,sum(amount_minor) AS allocated FROM public.party_allocations
      WHERE voided_at IS NULL GROUP BY organization_id,payment_id
    ) a ON a.organization_id=p.organization_id AND a.payment_id=p.id
    WHERE p.voided_at IS NULL AND a.allocated>p.amount_minor
  ),
  'party_document_overallocations', (
    SELECT count(*) FROM public.party_documents d JOIN (
      SELECT organization_id,document_id,sum(amount_minor) AS allocated FROM public.party_allocations
      WHERE voided_at IS NULL AND document_id IS NOT NULL GROUP BY organization_id,document_id
    ) a ON a.organization_id=d.organization_id AND a.document_id=d.id
    WHERE d.voided_at IS NULL AND a.allocated>d.amount_minor
  ),
  'unbalanced_accounting_journals', (
    SELECT count(*) FROM public.accounting_journals j LEFT JOIN (
      SELECT book_id,journal_id,count(*) AS entries,sum(debit) AS debit,sum(credit) AS credit
      FROM public.accounting_lines GROUP BY book_id,journal_id
    ) l ON l.book_id=j.book_id AND l.journal_id=j.id
    WHERE coalesce(l.entries,0)<2 OR l.debit IS DISTINCT FROM l.credit
  )
) AS audit_counts;
ROLLBACK;

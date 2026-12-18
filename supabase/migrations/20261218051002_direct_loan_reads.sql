-- Extend existing statements and reports with loan principal, without P&L impact.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

CREATE OR REPLACE FUNCTION private.customer_credit_read(p_query jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE shop uuid:=private.selected_cashbook_shop(); contact public.inventory_parties;
  answer jsonb; entries jsonb; more boolean; cursor jsonb; revision text;
BEGIN
  IF shop IS NULL OR private.party_role(shop) IS NULL THEN
    RAISE EXCEPTION 'Active verified owner or manager access is required' USING ERRCODE='42501';
  END IF;
  IF p_query IS NULL OR jsonb_typeof(p_query)<>'object' THEN RAISE EXCEPTION 'Invalid customer filter'; END IF;
  revision:=private.cashbook_revision();
  IF p_query ? 'revision' AND p_query->>'revision' IS DISTINCT FROM revision THEN
    RAISE EXCEPTION 'Customer accounts changed. Refresh before loading more entries' USING ERRCODE='PT409';
  END IF;
  IF p_query ? 'customerId' THEN
    SELECT * INTO contact FROM public.inventory_parties
      WHERE organization_id=shop AND id=(p_query->>'customerId')::uuid AND kind='customer';
    IF NOT FOUND THEN RAISE EXCEPTION 'Customer not found'; END IF;
    WITH activity AS (
      SELECT d.id,d.business_date,d.created_at,d.kind AS kind,d.amount_minor,d.remaining_minor,
        d.due_date,d.reference,d.note,d.voided_at,d.void_reason,loan_account.name AS account_name,
        coalesce(original.credit_workspace,false) AND NOT d.stock_linked AS manageable,
        CASE WHEN d.voided_at IS NULL THEN d.amount_minor ELSE 0 END AS delta
      FROM private.party_document_balances d
      LEFT JOIN public.party_documents original ON original.organization_id=shop AND original.id=d.id
      LEFT JOIN public.payment_accounts loan_account ON loan_account.organization_id=shop AND loan_account.id=original.loan_account_id
      WHERE d.organization_id=shop AND d.party_id=contact.id
      UNION ALL
      SELECT p.id,p.business_date,p.created_at,CASE WHEN p.opening THEN 'OPENING_ADVANCE' ELSE 'PAYMENT' END,
        p.amount_minor,p.remaining_minor,NULL,p.reference,p.note,p.voided_at,p.void_reason,a.name,original.credit_workspace,
        CASE WHEN p.voided_at IS NULL THEN -p.amount_minor ELSE 0 END
      FROM private.party_payment_balances p
      JOIN public.party_payments original ON original.organization_id=shop AND original.id=p.id
      LEFT JOIN public.payment_accounts a ON a.organization_id=shop AND a.id=p.account_id
      WHERE p.organization_id=shop AND p.party_id=contact.id
      UNION ALL
      SELECT p.id,p.business_date,p.created_at,'PAYMENT',p.amount_paisa,0,NULL,coalesce(d.reference,''),'',
        reversal.created_at,reversal.reversal_reason,a.name,false,
        CASE WHEN reversal.id IS NULL AND balance.reversal_id IS NULL THEN -p.amount_paisa ELSE 0 END
      FROM public.inventory_payments p
      JOIN public.inventory_documents d ON d.organization_id=shop AND d.id=p.document_id
      JOIN public.inventory_document_balances balance ON balance.organization_id=shop AND balance.id=d.id
      LEFT JOIN public.inventory_payments reversal ON reversal.organization_id=shop AND reversal.reverses_payment_id=p.id
      LEFT JOIN public.payment_accounts a ON a.organization_id=shop AND a.id=p.account_id
      WHERE p.organization_id=shop AND d.party_id=contact.id AND d.kind='sale' AND p.reverses_payment_id IS NULL
    ), running AS (
      SELECT *,sum(delta) OVER(ORDER BY business_date,created_at,id ROWS UNBOUNDED PRECEDING)::text AS running_minor
      FROM activity
    ), bounded AS (
      SELECT *,row_number() OVER(ORDER BY business_date DESC,created_at DESC,id DESC) AS position
      FROM running WHERE NOT(p_query ? 'historyAfter') OR
        (business_date,created_at,id)<((p_query->'historyAfter'->>'date')::date,
          (p_query->'historyAfter'->>'at')::timestamptz,(p_query->'historyAfter'->>'id')::uuid)
      ORDER BY business_date DESC,created_at DESC,id DESC LIMIT 51
    ) SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'date',business_date,'createdAt',created_at,'kind',kind,
      'amountMinor',amount_minor::text,'remainingMinor',remaining_minor::text,'dueDate',due_date,
      'reference',reference,'note',note,'voidedAt',voided_at,'voidReason',void_reason,
      'accountName',account_name,'manageable',manageable,'runningMinor',running_minor)
      ORDER BY business_date DESC,created_at DESC,id DESC) FILTER(WHERE position<=50),'[]'),count(*)>50
      INTO entries,more FROM bounded;
    IF more THEN cursor:=jsonb_build_object('date',entries->49->>'date','at',entries->49->>'createdAt','id',entries->49->>'id'); END IF;
    RETURN jsonb_build_object('organizationId',shop,'revision',revision,'contact',private.party_contact_json(contact),
      'history',entries,'hasMore',more,'cursor',cursor,'asOf',statement_timestamp());
  END IF;
  -- The existing party reader supplies bounded search, totals and contact paging.
  answer:=private.party_read(shop,(p_query-'partyId'-'accounts'-'obligations')||'{"kind":"CUSTOMER"}'::jsonb);
  SELECT jsonb_set(answer,'{rows}',coalesce(jsonb_agg(entry.value||jsonb_build_object('lastActivityDate',(
    SELECT max(business_date) FROM (
      SELECT business_date FROM private.party_document_balances WHERE organization_id=shop AND party_id=(entry.value->>'id')::uuid
      UNION ALL SELECT business_date FROM public.party_payments WHERE organization_id=shop AND party_id=(entry.value->>'id')::uuid
    ) activity)) ORDER BY entry.position),'[]')) INTO answer
  FROM jsonb_array_elements(answer->'rows') WITH ORDINALITY AS entry(value,position);
  RETURN answer||jsonb_build_object('organizationId',shop,'revision',revision);
END $$;



CREATE OR REPLACE FUNCTION private.customer_credit_activity(shop uuid) RETURNS SETOF jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH events AS (
    SELECT d.id,d.organization_id,d.party_id,'income'::text AS type,d.amount_minor AS amount,
      d.business_date,d.created_at,d.created_by,d.reference,d.note,d.voided_at,d.void_reason,d.voided_by,
      NULL::uuid AS account_id,'Customer receivable'::text AS account_name,'credit_sale'::text AS source_kind,
      'Credit sale'::text AS category_name
    FROM public.party_documents d
    WHERE d.organization_id=shop AND d.credit_workspace AND d.kind='SALE'
    UNION ALL
    SELECT d.id,d.organization_id,d.party_id,'loan_lent',d.amount_minor,d.business_date,d.created_at,d.created_by,
      d.reference,d.note,d.voided_at,d.void_reason,d.voided_by,d.loan_account_id,a.name,'loan_lent','Cash lent'
    FROM public.party_documents d JOIN public.payment_accounts a ON a.organization_id=shop AND a.id=d.loan_account_id
    WHERE d.organization_id=shop AND d.credit_workspace AND d.kind='LOAN'
    UNION ALL
    SELECT p.id,p.organization_id,p.party_id,'customer_receipt',p.amount_minor,p.business_date,p.created_at,p.created_by,
      p.reference,p.note,p.voided_at,p.void_reason,p.voided_by,p.account_id,a.name,'customer_receipt','Customer payment / advance'
    FROM public.party_payments p
    JOIN public.payment_accounts a ON a.organization_id=shop AND a.id=p.account_id
    WHERE p.organization_id=shop AND p.credit_workspace AND NOT p.opening
  ) SELECT jsonb_build_object('id',e.id,'organization_id',shop,'type',e.type,'amount_paisa',e.amount,
    'category_id',NULL,'category_name',e.category_name,'account_id',coalesce(e.account_id::text,''),'account_name',e.account_name,
    'business_date',e.business_date,'device_entry_time',e.created_at,'created_at',e.created_at,
    'updated_at',coalesce(e.voided_at,e.created_at),'created_by',e.created_by,'created_by_name',coalesce(actor.full_name,'Not recorded'),
    'raw_text',e.category_name||' · '||customer.name||CASE WHEN e.reference<>'' THEN ' · '||e.reference ELSE '' END,
    'note',e.note,'status',CASE WHEN e.voided_at IS NULL THEN 'active' ELSE 'voided' END,
    'voided_at',e.voided_at,'void_reason',e.void_reason,'voided_by',e.voided_by,'adjustment_dir',NULL,
    'idempotency_key',e.id::text,'source_kind',e.source_kind,'customer_id',e.party_id)
  FROM events e
  JOIN public.inventory_parties customer ON customer.organization_id=shop AND customer.id=e.party_id AND customer.kind='customer'
  LEFT JOIN public.profiles actor ON actor.id=e.created_by
  WHERE shop=private.selected_cashbook_shop() AND private.current_user_meets_mfa_requirement()
$$;

CREATE OR REPLACE FUNCTION private.supplier_credit_activity(shop uuid) RETURNS SETOF jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH events AS (
    SELECT d.id,d.organization_id,d.party_id,'expense'::text AS type,d.amount_minor AS amount,
      d.business_date,d.created_at,d.created_by,d.reference,d.note,d.voided_at,d.void_reason,d.voided_by,
      NULL::uuid AS account_id,'Supplier payable'::text AS account_name,'credit_bill'::text AS source_kind,
      'Credit expense bill'::text AS category_name
    FROM public.party_documents d
    WHERE d.organization_id=shop AND d.credit_workspace AND d.kind='BILL'
    UNION ALL
    SELECT d.id,d.organization_id,d.party_id,'loan_borrowed',d.amount_minor,d.business_date,d.created_at,d.created_by,
      d.reference,d.note,d.voided_at,d.void_reason,d.voided_by,d.loan_account_id,a.name,'loan_borrowed','Cash borrowed'
    FROM public.party_documents d JOIN public.payment_accounts a ON a.organization_id=shop AND a.id=d.loan_account_id
    WHERE d.organization_id=shop AND d.credit_workspace AND d.kind='LOAN'
    UNION ALL
    SELECT p.id,p.organization_id,p.party_id,'supplier_payment',p.amount_minor,p.business_date,p.created_at,p.created_by,
      p.reference,p.note,p.voided_at,p.void_reason,p.voided_by,p.account_id,a.name,'supplier_payment','Supplier payment / advance'
    FROM public.party_payments p
    JOIN public.payment_accounts a ON a.organization_id=shop AND a.id=p.account_id
    WHERE p.organization_id=shop AND p.credit_workspace AND NOT p.opening
  ) SELECT jsonb_build_object('id',e.id,'organization_id',shop,'type',e.type,'amount_paisa',e.amount,
    'category_id',NULL,'category_name',e.category_name,'account_id',coalesce(e.account_id::text,''),'account_name',e.account_name,
    'business_date',e.business_date,'device_entry_time',e.created_at,'created_at',e.created_at,
    'updated_at',coalesce(e.voided_at,e.created_at),'created_by',e.created_by,'created_by_name',coalesce(actor.full_name,'Not recorded'),
    'raw_text',e.category_name||' · '||customer.name||CASE WHEN e.reference<>'' THEN ' · '||e.reference ELSE '' END,
    'note',e.note,'status',CASE WHEN e.voided_at IS NULL THEN 'active' ELSE 'voided' END,
    'voided_at',e.voided_at,'void_reason',e.void_reason,'voided_by',e.voided_by,'adjustment_dir',NULL,
    'idempotency_key',e.id::text,'source_kind',e.source_kind,'supplier_id',e.party_id)
  FROM events e
  JOIN public.inventory_parties customer ON customer.organization_id=shop AND customer.id=e.party_id AND customer.kind='vendor'
  LEFT JOIN public.profiles actor ON actor.id=e.created_by
  WHERE shop=private.selected_cashbook_shop() AND private.current_user_meets_mfa_requirement()
$$;

CREATE OR REPLACE FUNCTION private.cashbook_report_values(shop uuid,filters jsonb,requested text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  WITH rows AS MATERIALIZED (
    SELECT business_date,amount_paisa,type,adjustment_dir,category_id,category_name,source_kind
    FROM private.cashbook_activity_rows(shop,filters||'{"status":"active"}'::jsonb)
  ), dates AS (
    SELECT coalesce(nullif(filters->>'startDate','')::date,min(business_date),(filters->>'endDate')::date) AS first,
      (filters->>'endDate')::date AS last FROM rows
  ), bounds AS (
    SELECT first,last,CASE WHEN requested='month' THEN 'month'
      WHEN requested='week' AND last-first<1461 THEN 'week'
      WHEN requested='day' AND last-first<366 THEN 'day'
      WHEN last-first<31 THEN 'day' WHEN last-first<120 THEN 'week' ELSE 'month' END AS grouping FROM dates
  ), totals AS (
    SELECT coalesce(sum(amount_paisa) FILTER(WHERE type='income'),0) AS income_paisa,
      coalesce(sum(amount_paisa) FILTER(WHERE type='expense'),0) AS expense_paisa,
      coalesce(sum(CASE WHEN type='income' THEN amount_paisa WHEN type='expense' THEN -amount_paisa END),0) AS net_profit_paisa,
      coalesce(sum(amount_paisa) FILTER(WHERE type='capital_in'),0) AS capital_in_paisa,
      coalesce(sum(amount_paisa) FILTER(WHERE type='withdrawal'),0) AS withdrawal_paisa,
      coalesce(sum(amount_paisa) FILTER(WHERE type='adjustment' AND adjustment_dir='in'),0) AS adjustment_in_paisa,
      coalesce(sum(amount_paisa) FILTER(WHERE type='adjustment' AND adjustment_dir='out'),0) AS adjustment_out_paisa,
      coalesce(sum(amount_paisa) FILTER(WHERE source_kind='credit_sale'),0) AS credit_sales_paisa,
      coalesce(sum(amount_paisa) FILTER(WHERE type='customer_receipt'),0) AS customer_receipts_paisa,
      coalesce(sum(amount_paisa) FILTER(WHERE source_kind='credit_bill'),0) AS credit_bills_paisa,
      coalesce(sum(amount_paisa) FILTER(WHERE type='supplier_payment'),0) AS supplier_payments_paisa,
      coalesce(sum(amount_paisa) FILTER(WHERE type='loan_lent'),0) AS loan_lent_paisa,
      coalesce(sum(amount_paisa) FILTER(WHERE type='loan_borrowed'),0) AS loan_borrowed_paisa,
      count(*) AS transaction_count FROM rows
  ), trend AS (
    SELECT date_trunc(bounds.grouping,business_date::timestamp)::date::text AS key,
      coalesce(sum(amount_paisa) FILTER(WHERE type='income'),0) AS income_paisa,
      coalesce(sum(amount_paisa) FILTER(WHERE type='expense'),0) AS expense_paisa,
      coalesce(sum(CASE WHEN type='income' THEN amount_paisa WHEN type='expense' THEN -amount_paisa END),0) AS net_profit_paisa,
      count(*) AS transaction_count FROM rows CROSS JOIN bounds GROUP BY 1
  ), categories AS (
    SELECT coalesce(category_id::text,CASE WHEN source_kind='cashbook' THEN 'uncategorised' ELSE source_kind END)||':'||type AS key,category_id,type,category_name,
      sum(amount_paisa) AS total_paisa,count(*) AS entry_count
    FROM rows GROUP BY category_id,category_name,type,source_kind
  ) SELECT jsonb_build_object('range',jsonb_build_object('fromDate',first,'toDate',last),'grouping',grouping,
    'totals',(SELECT to_jsonb(totals) FROM totals),'trend',coalesce((SELECT jsonb_agg(trend ORDER BY key) FROM trend),'[]'),
    'categories',coalesce((SELECT jsonb_agg(categories ORDER BY total_paisa DESC,key) FROM categories),'[]')) FROM bounds
$$;
NOTIFY pgrst, 'reload schema';
COMMIT;

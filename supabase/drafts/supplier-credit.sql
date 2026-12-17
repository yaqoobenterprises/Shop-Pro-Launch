-- Development SQL candidate only. Execute in disposable PostgreSQL tests, not production.
-- Promotion requires a CLI-generated migration, native PostgreSQL/Supabase checks and approved release.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

CREATE FUNCTION private.supplier_credit_write(p_operation uuid,p_action text,p_data jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE shop uuid:=private.selected_cashbook_shop(); actor uuid:=auth.uid();
  contact public.inventory_parties; document public.party_documents; payment public.party_payments;
  saved public.party_operations; intent jsonb:=jsonb_build_object('workspace','supplier_credit','action',p_action,'data',p_data);
  answer jsonb; amount bigint; paid bigint; opening bigint; day date; due date; reason text;
BEGIN
  IF shop IS NULL THEN RAISE EXCEPTION 'An active verified shop is required' USING ERRCODE='42501'; END IF;
  PERFORM private.lock_inventory(shop);
  IF p_operation IS NULL OR p_action IS NULL OR p_action NOT IN
    ('CREATE','EDIT','ARCHIVE','RESTORE','BILL','PAY','VOID_DOCUMENT','VOID_PAYMENT')
    OR p_data IS NULL OR jsonb_typeof(p_data)<>'object' THEN
    RAISE EXCEPTION 'Invalid supplier credit operation' USING ERRCODE='22023';
  END IF;
  SELECT * INTO saved FROM public.party_operations WHERE organization_id=shop AND operation=p_operation;
  IF FOUND THEN
    IF saved.actor IS DISTINCT FROM actor OR saved.intent IS DISTINCT FROM intent THEN
      RAISE EXCEPTION 'This posting reference was already used with different details' USING ERRCODE='22023';
    END IF;
    RETURN saved.result;
  END IF;
  IF p_action IN ('CREATE','EDIT') AND
    (coalesce(length(btrim(p_data->>'name')),0) NOT BETWEEN 1 AND 100
      OR length(coalesce(p_data->>'phone',''))>40 OR length(coalesce(p_data->>'notes',''))>500) THEN
    RAISE EXCEPTION 'Enter a supplier name of 1 to 100 characters, phone up to 40 and notes up to 500';
  END IF;
  IF p_action='CREATE' THEN
    INSERT INTO public.inventory_parties(id,organization_id,kind,name,phone,notes)
      VALUES(gen_random_uuid(),shop,'vendor',btrim(p_data->>'name'),btrim(coalesce(p_data->>'phone','')),coalesce(p_data->>'notes',''))
      RETURNING * INTO contact;
    opening:=CASE WHEN coalesce(p_data->>'openingMinor','0')='0' THEN 0 ELSE private.party_amount(p_data->>'openingMinor') END;
    IF opening>0 THEN
      day:=private.party_date(shop,p_data->>'date');
      IF p_data->>'openingDirection'='DUE' THEN
        INSERT INTO public.party_documents(organization_id,party_id,kind,amount_minor,business_date,reference,created_by,credit_workspace)
          VALUES(shop,contact.id,'OPENING',opening,day,'Opening balance',actor,true) RETURNING * INTO document;
      ELSIF p_data->>'openingDirection'='ADVANCE' THEN
        INSERT INTO public.party_payments(organization_id,party_id,opening,amount_minor,business_date,reference,created_by,credit_workspace)
          VALUES(shop,contact.id,true,opening,day,'Opening advance',actor,true) RETURNING * INTO payment;
      ELSE RAISE EXCEPTION 'Choose opening balance or opening advance'; END IF;
    END IF;
  ELSE
    SELECT * INTO contact FROM public.inventory_parties
      WHERE organization_id=shop AND id=(p_data->>'supplierId')::uuid AND kind='vendor' FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Supplier not found'; END IF;
    IF NOT contact.active AND p_action<>'RESTORE' THEN RAISE EXCEPTION 'Restore this supplier before recording activity'; END IF;
    IF p_action IN ('EDIT','ARCHIVE','RESTORE') AND (p_data->>'version')::integer IS DISTINCT FROM contact.version THEN
      RAISE EXCEPTION 'This supplier changed. Refresh before saving' USING ERRCODE='PT409';
    END IF;
    IF p_action='EDIT' THEN
      UPDATE public.inventory_parties SET name=btrim(p_data->>'name'),phone=btrim(coalesce(p_data->>'phone','')),
        notes=coalesce(p_data->>'notes',''),version=version+1 WHERE id=contact.id RETURNING * INTO contact;
    ELSIF p_action IN ('ARCHIVE','RESTORE') THEN
      answer:=private.party_contact_json(contact);
      IF p_action='ARCHIVE' AND (answer->>'dueMinor'<>'0' OR answer->>'advanceMinor'<>'0') THEN
        RAISE EXCEPTION 'Clear the outstanding balance and advance before archiving';
      END IF;
      UPDATE public.inventory_parties SET active=(p_action='RESTORE'),version=version+1
        WHERE id=contact.id RETURNING * INTO contact;
    ELSIF p_action IN ('BILL','PAY') THEN
      amount:=private.party_amount(p_data->>'amountMinor'); day:=private.party_date(shop,p_data->>'date');
      paid:=CASE WHEN p_action='PAY' THEN amount WHEN coalesce(p_data->>'paidMinor','0')='0' THEN 0
        ELSE private.party_amount(p_data->>'paidMinor') END;
      -- Cashbook posting locks the account before its read revision. Keep the
      -- same order before inserting credit documents that also bump that revision.
      IF paid>0 THEN
        PERFORM 1 FROM public.payment_accounts WHERE organization_id=shop AND id=(p_data->>'accountId')::uuid AND is_active FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Choose an active paying account in this shop'; END IF;
      END IF;
      IF length(coalesce(p_data->>'reference',''))>100 OR length(coalesce(p_data->>'note',''))>500 THEN
        RAISE EXCEPTION 'Reference must be at most 100 characters and notes at most 500';
      END IF;
      IF p_action='BILL' THEN
        IF p_data->>'classification' IS DISTINCT FROM 'OPERATING_EXPENSE' THEN
          RAISE EXCEPTION 'Only confirmed operating expense bills are supported; do not use for inventory, loans or assets' USING ERRCODE='22023';
        END IF;
        due:=nullif(p_data->>'dueDate','')::date;
        IF due IS NOT NULL AND (p_data->>'dueDate' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR due<day) THEN
          RAISE EXCEPTION 'Due date must be on or after the bill date';
        END IF;
        IF paid>amount THEN RAISE EXCEPTION 'Paid now cannot exceed the bill total. Record extra money as a supplier advance'; END IF;
        INSERT INTO public.party_documents(organization_id,party_id,kind,amount_minor,business_date,due_date,reference,note,created_by,credit_workspace)
          VALUES(shop,contact.id,'BILL',amount,day,due,btrim(coalesce(p_data->>'reference','')),coalesce(p_data->>'note',''),actor,true)
          RETURNING * INTO document;
      END IF;
      IF paid>0 THEN
        IF nullif(p_data->>'accountId','') IS NULL THEN RAISE EXCEPTION 'Choose the account paying this amount'; END IF;
        INSERT INTO public.party_payments(organization_id,party_id,amount_minor,account_id,business_date,reference,note,created_by,credit_workspace)
          VALUES(shop,contact.id,paid,(p_data->>'accountId')::uuid,day,btrim(coalesce(p_data->>'reference','')),
            coalesce(p_data->>'note',''),actor,true) RETURNING * INTO payment;
        -- This is the sole cash posting. No duplicate expense transaction is inserted.
        PERFORM private.party_cash(payment,'vendor');
      END IF;
      PERFORM private.customer_credit_fifo(shop,contact.id);
    ELSE
      reason:=btrim(coalesce(p_data->>'reason',''));
      IF length(reason) NOT BETWEEN 3 AND 500 THEN RAISE EXCEPTION 'Enter a cancellation reason of 3 to 500 characters'; END IF;
      IF p_action='VOID_DOCUMENT' THEN
        SELECT * INTO document FROM public.party_documents WHERE organization_id=shop AND party_id=contact.id
          AND id=(p_data->>'entryId')::uuid AND credit_workspace AND voided_at IS NULL FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Active supplier credit entry not found'; END IF;
        UPDATE public.party_allocations SET voided_at=now(),void_reason=reason,voided_by=actor
          WHERE organization_id=shop AND party_id=contact.id AND document_id=document.id AND voided_at IS NULL;
        UPDATE public.party_documents SET voided_at=now(),void_reason=reason,voided_by=actor WHERE id=document.id;
      ELSE
        SELECT * INTO payment FROM public.party_payments WHERE organization_id=shop AND party_id=contact.id
          AND id=(p_data->>'entryId')::uuid AND credit_workspace AND voided_at IS NULL FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Active supplier payment not found'; END IF;
        PERFORM private.party_cash(payment,'vendor',true);
        UPDATE public.party_payments SET voided_at=now(),void_reason=reason,voided_by=actor WHERE id=payment.id;
      END IF;
      -- Freed credit is reapplied to the oldest remaining debt. It never posts cash again.
      PERFORM private.customer_credit_fifo(shop,contact.id);
    END IF;
  END IF;
  answer:=jsonb_build_object('organizationId',shop,'supplier',private.party_contact_json(contact),
    'documentId',document.id,'paymentId',payment.id,'operation',p_operation);
  INSERT INTO public.party_operations(organization_id,operation,actor,intent,result)
    VALUES(shop,p_operation,actor,intent,answer);
  RETURN answer;
END $$;

CREATE FUNCTION public.supplier_credit_write(p_operation uuid,p_action text,p_data jsonb) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
  SELECT private.supplier_credit_write(p_operation,p_action,p_data)
$$;
REVOKE ALL ON FUNCTION private.supplier_credit_write(uuid,text,jsonb),public.supplier_credit_write(uuid,text,jsonb)
FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.supplier_credit_write(uuid,text,jsonb),public.supplier_credit_write(uuid,text,jsonb) TO authenticated;

CREATE FUNCTION private.supplier_credit_activity(shop uuid) RETURNS SETOF jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH events AS (
    SELECT d.id,d.organization_id,d.party_id,'expense'::text AS type,d.amount_minor AS amount,
      d.business_date,d.created_at,d.created_by,d.reference,d.note,d.voided_at,d.void_reason,d.voided_by,
      NULL::uuid AS account_id,'Supplier payable'::text AS account_name,'credit_bill'::text AS source_kind,
      'Credit expense bill'::text AS category_name
    FROM public.party_documents d
    WHERE d.organization_id=shop AND d.credit_workspace AND d.kind='BILL'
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

REVOKE ALL ON FUNCTION private.supplier_credit_activity(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.supplier_credit_activity(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION private.cashbook_activity_rows(shop uuid,filters jsonb,before_time timestamptz DEFAULT NULL,
  before_id uuid DEFAULT NULL,take integer DEFAULT NULL)
RETURNS TABLE(id uuid,device_entry_time timestamptz,business_date date,type text,amount_paisa bigint,
  category_id uuid,category_name text,account_id text,adjustment_dir text,status text,source_kind text,payload jsonb)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  WITH activity AS (
    SELECT t.id,t.device_entry_time,t.business_date,t.type::text,t.amount_paisa,t.category_id,
      coalesce(c.name,CASE t.type::text WHEN 'income' THEN 'General Income' WHEN 'expense' THEN 'General Expense' ELSE 'Uncategorised' END) AS category_name,
      t.account_id::text,t.adjustment_dir::text,t.status::text,'cashbook'::text AS source_kind,t.raw_text,t.note,
      to_jsonb(t)||jsonb_build_object('category_name',c.name,'account_name',a.name,'source_kind','cashbook') AS payload
    FROM public.transactions t
    LEFT JOIN public.categories c ON c.organization_id=shop AND c.id=t.category_id
    LEFT JOIN public.payment_accounts a ON a.organization_id=shop AND a.id=t.account_id
    WHERE t.organization_id=shop
    UNION ALL
    SELECT (r->>'id')::uuid,(r->>'device_entry_time')::timestamptz,(r->>'business_date')::date,r->>'type',
      (r->>'amount_paisa')::bigint,NULL::uuid,r->>'category_name',r->>'account_id',NULL::text,r->>'status',
      r->>'source_kind',r->>'raw_text',r->>'note',r
    FROM private.customer_credit_activity(shop) r
    UNION ALL
    SELECT (r->>'id')::uuid,(r->>'device_entry_time')::timestamptz,(r->>'business_date')::date,r->>'type',
      (r->>'amount_paisa')::bigint,NULL::uuid,r->>'category_name',r->>'account_id',NULL::text,r->>'status',
      r->>'source_kind',r->>'raw_text',r->>'note',r
    FROM private.supplier_credit_activity(shop) r
  ) SELECT id,device_entry_time,business_date,type,amount_paisa,category_id,category_name,account_id,adjustment_dir,status,source_kind,payload
  FROM activity t WHERE shop=(SELECT public.get_auth_org_id())
    AND (nullif(filters->>'startDate','') IS NULL OR t.business_date >= (filters->>'startDate')::date)
    AND (nullif(filters->>'endDate','') IS NULL OR t.business_date <= (filters->>'endDate')::date)
    AND (coalesce(filters->>'type','all')='all' OR t.type=filters->>'type')
    AND (coalesce(filters->>'status','all')='all' OR t.status=filters->>'status')
    AND (nullif(nullif(filters->>'categoryId','all'),'') IS NULL OR t.category_id=nullif(nullif(filters->>'categoryId','all'),'')::uuid)
    AND (nullif(nullif(filters->>'accountId','all'),'') IS NULL OR t.account_id=filters->>'accountId')
    AND (nullif(btrim(filters->>'searchQuery'),'') IS NULL OR strpos(lower(t.raw_text),lower(btrim(filters->>'searchQuery')))>0
      OR strpos(lower(t.note),lower(btrim(filters->>'searchQuery')))>0)
    AND (before_time IS NULL OR (t.device_entry_time,t.id)<(before_time,before_id))
  ORDER BY t.device_entry_time DESC,t.id DESC LIMIT take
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

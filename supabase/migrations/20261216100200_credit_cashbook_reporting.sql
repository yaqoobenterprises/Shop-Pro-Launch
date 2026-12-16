BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DO $$ DECLARE tab text; BEGIN
  FOREACH tab IN ARRAY ARRAY['party_documents','party_payments','party_allocations','inventory_parties'] LOOP
    EXECUTE format('CREATE TRIGGER cashbook_read_insert AFTER INSERT ON public.%I REFERENCING NEW TABLE AS changed_new FOR EACH STATEMENT EXECUTE FUNCTION private.bump_cashbook_read_revision()',tab);
    EXECUTE format('CREATE TRIGGER cashbook_read_update AFTER UPDATE ON public.%I REFERENCING OLD TABLE AS changed_old NEW TABLE AS changed_new FOR EACH STATEMENT EXECUTE FUNCTION private.bump_cashbook_read_revision()',tab);
    EXECUTE format('CREATE TRIGGER cashbook_read_delete AFTER DELETE ON public.%I REFERENCING OLD TABLE AS changed_old FOR EACH STATEMENT EXECUTE FUNCTION private.bump_cashbook_read_revision()',tab);
  END LOOP;
END $$;

CREATE FUNCTION private.cashbook_activity_rows(shop uuid,filters jsonb,before_time timestamptz DEFAULT NULL,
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

CREATE OR REPLACE FUNCTION public.cashbook_read_page(p_filters jsonb,p_revision text DEFAULT NULL,
  p_cursor jsonb DEFAULT NULL,p_limit integer DEFAULT 1000)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE revision text:=private.cashbook_revision(); shop uuid:=public.get_auth_org_id();
  cap integer:=least(1000,greatest(1,coalesce(p_limit,1000))); result jsonb;
BEGIN
  IF p_revision IS NOT NULL AND p_revision<>revision THEN RAISE EXCEPTION 'Cash Book changed' USING ERRCODE='PT409'; END IF;
  IF p_cursor IS NOT NULL AND (p_cursor->>'time' IS NULL OR p_cursor->>'id' IS NULL OR p_revision IS NULL) THEN
    RAISE EXCEPTION 'A cursor requires time, ID and revision' USING ERRCODE='22023';
  END IF;
  WITH matching AS MATERIALIZED (
    SELECT t.id,t.device_entry_time,t.payload AS row FROM private.cashbook_activity_rows(shop,p_filters,
      (p_cursor->>'time')::timestamptz,(p_cursor->>'id')::uuid,cap+1) t
  ), page AS MATERIALIZED (SELECT * FROM matching ORDER BY device_entry_time DESC,id DESC LIMIT cap)
  SELECT jsonb_build_object('organizationId',shop,'revision',revision,'asOf',statement_timestamp(),
    'records',coalesce((SELECT jsonb_agg(row ORDER BY device_entry_time DESC,id DESC) FROM page),'[]'::jsonb),
    'next',CASE WHEN (SELECT count(*) FROM matching)>cap THEN
      (SELECT jsonb_build_object('time',device_entry_time,'id',id) FROM page ORDER BY device_entry_time,id LIMIT 1) END)
    INTO result;
  RETURN result;
END $$;

CREATE FUNCTION public.cashbook_activity_page(p_filters jsonb,p_offset integer DEFAULT 0,p_limit integer DEFAULT 50)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE revision text:=private.cashbook_revision(); shop uuid:=public.get_auth_org_id(); answer jsonb;
BEGIN
  IF p_offset IS NULL OR p_offset<0 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'Choose a valid page offset and size' USING ERRCODE='22023';
  END IF;
  WITH matching AS MATERIALIZED (SELECT * FROM private.cashbook_activity_rows(shop,p_filters)),
  page AS (SELECT * FROM matching ORDER BY device_entry_time DESC,id DESC OFFSET p_offset LIMIT p_limit)
  SELECT jsonb_build_object('organizationId',shop,'revision',revision,'asOf',statement_timestamp(),
    'records',coalesce((SELECT jsonb_agg(payload ORDER BY device_entry_time DESC,id DESC) FROM page),'[]'),
    'count',(SELECT count(*) FROM matching)) INTO answer;
  RETURN answer;
END $$;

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
CREATE FUNCTION public.cashbook_monthly_summary(p_year integer,p_month integer DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE shop uuid:=public.get_auth_org_id(); answer jsonb;
BEGIN
  PERFORM private.cashbook_revision();
  IF p_year IS NULL OR p_year NOT BETWEEN 1900 AND 9998 OR (p_month IS NOT NULL AND p_month NOT BETWEEN 1 AND 12) THEN
    RAISE EXCEPTION 'Choose a valid year and month' USING ERRCODE='22023';
  END IF;
  WITH rows AS (
    SELECT * FROM private.cashbook_activity_rows(shop,jsonb_build_object('startDate',make_date(p_year,coalesce(p_month,1),1),
      'endDate',CASE WHEN p_month IS NULL THEN make_date(p_year,12,31) ELSE (make_date(p_year,p_month,1)+interval '1 month - 1 day')::date END,'status','active'))
  ), months AS (
    SELECT date_trunc('month',business_date)::date AS month_start,p_year AS year,extract(month FROM business_date)::integer AS month,
      coalesce(sum(amount_paisa) FILTER(WHERE type='income'),0) AS income_paisa,
      coalesce(sum(amount_paisa) FILTER(WHERE type='expense'),0) AS expense_paisa,
      coalesce(sum(CASE WHEN type='income' THEN amount_paisa WHEN type='expense' THEN -amount_paisa END),0) AS net_profit_paisa,
      coalesce(sum(amount_paisa) FILTER(WHERE type='capital_in'),0) AS capital_in_paisa,
      coalesce(sum(amount_paisa) FILTER(WHERE type='withdrawal'),0) AS withdrawal_paisa,
      coalesce(sum(amount_paisa) FILTER(WHERE type='adjustment' AND adjustment_dir='in'),0) AS adjustment_in_paisa,
      coalesce(sum(amount_paisa) FILTER(WHERE type='adjustment' AND adjustment_dir='out'),0) AS adjustment_out_paisa
    FROM rows GROUP BY 1,3
  ) SELECT coalesce(jsonb_agg(to_jsonb(months) ORDER BY month),'[]') INTO answer FROM months;
  RETURN jsonb_build_object('organizationId',shop,'rows',answer);
END $$;
REVOKE ALL ON FUNCTION public.cashbook_monthly_summary(integer,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.cashbook_monthly_summary(integer,integer) TO authenticated;
REVOKE ALL ON FUNCTION private.cashbook_activity_rows(uuid,jsonb,timestamptz,uuid,integer),
  public.cashbook_activity_page(jsonb,integer,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.cashbook_activity_rows(uuid,jsonb,timestamptz,uuid,integer),
  public.cashbook_activity_page(jsonb,integer,integer) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;

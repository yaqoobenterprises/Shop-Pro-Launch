SET LOCAL lock_timeout = '5s';

CREATE TABLE private.cashbook_read_revisions (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  revision bigint NOT NULL
);
ALTER TABLE private.cashbook_read_revisions ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION private.bump_cashbook_read_revision()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE changed text;
BEGIN
  changed := CASE TG_OP WHEN 'DELETE' THEN 'SELECT organization_id FROM changed_old'
    WHEN 'UPDATE' THEN 'SELECT organization_id FROM changed_old UNION SELECT organization_id FROM changed_new'
    ELSE 'SELECT organization_id FROM changed_new' END;
  EXECUTE 'INSERT INTO private.cashbook_read_revisions AS r (organization_id,revision)
    SELECT DISTINCT shop.organization_id,1 FROM ('||changed||') shop
    JOIN public.organizations o ON o.id=shop.organization_id ORDER BY shop.organization_id
    ON CONFLICT (organization_id) DO UPDATE SET revision=r.revision+1';
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.bump_cashbook_read_revision() FROM PUBLIC,anon,authenticated;
DO $$
DECLARE tab text;
BEGIN
  FOREACH tab IN ARRAY ARRAY['transactions','payment_accounts','categories','account_ledger_entries'] LOOP
    EXECUTE format('CREATE TRIGGER cashbook_read_insert AFTER INSERT ON public.%I REFERENCING NEW TABLE AS changed_new FOR EACH STATEMENT EXECUTE FUNCTION private.bump_cashbook_read_revision()',tab);
    EXECUTE format('CREATE TRIGGER cashbook_read_update AFTER UPDATE ON public.%I REFERENCING OLD TABLE AS changed_old NEW TABLE AS changed_new FOR EACH STATEMENT EXECUTE FUNCTION private.bump_cashbook_read_revision()',tab);
    EXECUTE format('CREATE TRIGGER cashbook_read_delete AFTER DELETE ON public.%I REFERENCING OLD TABLE AS changed_old FOR EACH STATEMENT EXECUTE FUNCTION private.bump_cashbook_read_revision()',tab);
  END LOOP;
END $$;

CREATE FUNCTION private.cashbook_revision()
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE shop uuid:=private.selected_cashbook_shop();
BEGIN
  IF shop IS NULL OR NOT coalesce(private.current_user_meets_mfa_requirement(),false) THEN
    RAISE EXCEPTION 'An active verified shop is required' USING ERRCODE='42501';
  END IF;
  RETURN coalesce((SELECT revision::text FROM private.cashbook_read_revisions WHERE organization_id=shop),'0');
END $$;
CREATE FUNCTION public.cashbook_read_revision()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT jsonb_build_object('organizationId',public.get_auth_org_id(),'revision',private.cashbook_revision())
$$;

CREATE FUNCTION private.cashbook_scoped_rows(shop uuid,filters jsonb,before_time timestamptz DEFAULT NULL,
  before_id uuid DEFAULT NULL,take integer DEFAULT NULL)
RETURNS SETOF public.transactions LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT t.* FROM public.transactions t
  WHERE t.organization_id=shop AND shop=(SELECT public.get_auth_org_id())
    AND (nullif(filters->>'startDate','') IS NULL OR t.business_date >= (filters->>'startDate')::date)
    AND (nullif(filters->>'endDate','') IS NULL OR t.business_date <= (filters->>'endDate')::date)
    AND (coalesce(filters->>'type','all')='all' OR t.type::text=filters->>'type')
    AND (coalesce(filters->>'status','all')='all' OR t.status::text=filters->>'status')
    AND (nullif(nullif(filters->>'categoryId','all'),'') IS NULL OR t.category_id=nullif(nullif(filters->>'categoryId','all'),'')::uuid)
    AND (nullif(nullif(filters->>'accountId','all'),'') IS NULL OR t.account_id=nullif(nullif(filters->>'accountId','all'),'')::uuid)
    AND (nullif(btrim(filters->>'searchQuery'),'') IS NULL OR strpos(lower(t.raw_text),lower(btrim(filters->>'searchQuery')))>0
      OR strpos(lower(t.note),lower(btrim(filters->>'searchQuery')))>0)
    AND (before_time IS NULL OR (t.device_entry_time,t.id)<(before_time,before_id))
  ORDER BY t.device_entry_time DESC,t.id DESC LIMIT take
$$;

CREATE FUNCTION public.cashbook_read_page(p_filters jsonb,p_revision text DEFAULT NULL,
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
    SELECT t.id,t.device_entry_time,to_jsonb(t)||jsonb_build_object('category_name',c.name,'account_name',a.name) AS row
    FROM private.cashbook_scoped_rows(shop,p_filters,(p_cursor->>'time')::timestamptz,(p_cursor->>'id')::uuid,cap+1) t
    LEFT JOIN public.categories c ON c.id=t.category_id AND c.organization_id=shop
    LEFT JOIN public.payment_accounts a ON a.id=t.account_id AND a.organization_id=shop
  ), page AS MATERIALIZED (SELECT * FROM matching ORDER BY device_entry_time DESC,id DESC LIMIT cap)
  SELECT jsonb_build_object('organizationId',shop,'revision',revision,'asOf',statement_timestamp(),
    'records',coalesce((SELECT jsonb_agg(row ORDER BY device_entry_time DESC,id DESC) FROM page),'[]'::jsonb),
    'next',CASE WHEN (SELECT count(*) FROM matching)>cap THEN
      (SELECT jsonb_build_object('time',device_entry_time,'id',id) FROM page ORDER BY device_entry_time,id LIMIT 1) END)
  INTO result;
  RETURN result;
END $$;

CREATE FUNCTION private.cashbook_report_values(shop uuid,filters jsonb,requested text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  WITH rows AS MATERIALIZED (
    SELECT business_date,amount_paisa,type,adjustment_dir,category_id
    FROM private.cashbook_scoped_rows(shop,filters||'{"status":"active"}'::jsonb)
  ), dates AS (
    SELECT coalesce(nullif(filters->>'startDate','')::date,min(business_date),(filters->>'endDate')::date) AS first,
      (filters->>'endDate')::date AS last FROM rows
  ), bounds AS (
    SELECT first,last,CASE WHEN requested='month' THEN 'month'
      WHEN requested='week' AND last-first<1461 THEN 'week'
      WHEN requested='day' AND last-first<366 THEN 'day'
      WHEN last-first<31 THEN 'day' WHEN last-first<120 THEN 'week' ELSE 'month' END AS grouping FROM dates
  ), totals AS (
    SELECT coalesce(sum(amount_paisa) FILTER (WHERE type='income'),0) AS income_paisa,
      coalesce(sum(amount_paisa) FILTER (WHERE type='expense'),0) AS expense_paisa,
      coalesce(sum(CASE WHEN type='income' THEN amount_paisa WHEN type='expense' THEN -amount_paisa END),0) AS net_profit_paisa,
      coalesce(sum(amount_paisa) FILTER (WHERE type='capital_in'),0) AS capital_in_paisa,
      coalesce(sum(amount_paisa) FILTER (WHERE type='withdrawal'),0) AS withdrawal_paisa,
      coalesce(sum(amount_paisa) FILTER (WHERE type='adjustment' AND adjustment_dir='in'),0) AS adjustment_in_paisa,
      coalesce(sum(amount_paisa) FILTER (WHERE type='adjustment' AND adjustment_dir='out'),0) AS adjustment_out_paisa,
      count(*) AS transaction_count FROM rows
  ), trend AS (
    SELECT date_trunc(bounds.grouping,business_date::timestamp)::date::text AS key,
      coalesce(sum(amount_paisa) FILTER (WHERE type='income'),0) AS income_paisa,
      coalesce(sum(amount_paisa) FILTER (WHERE type='expense'),0) AS expense_paisa,
      coalesce(sum(CASE WHEN type='income' THEN amount_paisa WHEN type='expense' THEN -amount_paisa END),0) AS net_profit_paisa,
      count(*) AS transaction_count FROM rows CROSS JOIN bounds GROUP BY 1
  ), categories AS (
    SELECT coalesce(r.category_id::text,'uncategorised')||':'||r.type AS key,r.category_id,r.type,
      coalesce(c.name,CASE r.type WHEN 'income' THEN 'General Income' WHEN 'expense' THEN 'General Expense' ELSE 'Uncategorised' END) AS category_name,
      sum(r.amount_paisa) AS total_paisa,count(*) AS entry_count
    FROM rows r LEFT JOIN public.categories c ON c.id=r.category_id AND c.organization_id=shop GROUP BY r.category_id,c.name,r.type
  )
  SELECT jsonb_build_object('range',jsonb_build_object('fromDate',first,'toDate',last),'grouping',grouping,
    'totals',(SELECT to_jsonb(totals) FROM totals),'trend',coalesce((SELECT jsonb_agg(trend ORDER BY key) FROM trend),'[]'::jsonb),
    'categories',coalesce((SELECT jsonb_agg(categories ORDER BY total_paisa DESC,key) FROM categories),'[]'::jsonb))
  FROM bounds
$$;

CREATE FUNCTION public.cashbook_read_report(p_filters jsonb,p_group text DEFAULT 'auto',p_previous jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE revision text:=private.cashbook_revision(); shop uuid:=public.get_auth_org_id();
BEGIN
  IF p_filters->>'endDate' IS NULL OR (p_previous IS NOT NULL AND p_previous->>'endDate' IS NULL) THEN
    RAISE EXCEPTION 'Report end date is required' USING ERRCODE='22023';
  END IF;
  RETURN jsonb_build_object('organizationId',shop,'revision',revision,'asOf',statement_timestamp(),
    'report',private.cashbook_report_values(shop,p_filters,p_group),
    'comparison',CASE WHEN p_previous IS NOT NULL THEN private.cashbook_report_values(shop,p_previous,'auto') END);
END $$;

REVOKE ALL ON FUNCTION private.cashbook_revision(),private.cashbook_scoped_rows(uuid,jsonb,timestamptz,uuid,integer),
  private.cashbook_report_values(uuid,jsonb,text),public.cashbook_read_revision(),
  public.cashbook_read_page(jsonb,text,jsonb,integer),public.cashbook_read_report(jsonb,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.cashbook_revision(),private.cashbook_scoped_rows(uuid,jsonb,timestamptz,uuid,integer),
  private.cashbook_report_values(uuid,jsonb,text),public.cashbook_read_revision(),
  public.cashbook_read_page(jsonb,text,jsonb,integer),public.cashbook_read_report(jsonb,text,jsonb) TO authenticated;

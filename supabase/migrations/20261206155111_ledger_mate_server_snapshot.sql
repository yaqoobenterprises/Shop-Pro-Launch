-- A single statement snapshot for authorized AI reads. Money is returned as exact decimal strings.
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
CREATE FUNCTION private.ledger_mate_snapshot(p_request UUID,p_periods JSONB,p_terms TEXT[],p_balances BOOLEAN,p_details BOOLEAN)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE shop UUID:=private.ledger_mate_shop(); periods JSONB:=p_periods; result JSONB:='[]'; bounds JSONB;
  start_date DATE; end_date DATE; period_result JSONB; accounts JSONB:='[]'; account_count BIGINT:=0;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM private.ledger_mate_requests r WHERE r.id=p_request AND r.actor=auth.uid()
    AND r.organization_id=shop AND r.kind='chat' AND NOT r.finished AND r.expires_at>statement_timestamp()) THEN
    RAISE EXCEPTION 'AI request is missing, finished or expired' USING ERRCODE='42501';
  END IF;
  IF periods IS NULL OR jsonb_typeof(periods)<>'array' OR jsonb_array_length(periods)>2 OR p_terms IS NULL
    OR cardinality(p_terms)>8 OR EXISTS(SELECT 1 FROM unnest(p_terms) term WHERE term IS NULL OR length(term) NOT BETWEEN 1 AND 40)
    OR p_balances IS NULL OR p_details IS NULL THEN RAISE EXCEPTION 'Invalid AI snapshot scope'; END IF;
  IF jsonb_array_length(periods)=0 AND cardinality(p_terms)>0 THEN periods:='[{"allTime":true}]'::JSONB; END IF;
  FOR bounds IN SELECT value FROM jsonb_array_elements(periods) LOOP
    start_date:=NULL; end_date:=NULL;
    IF bounds->>'allTime' IS DISTINCT FROM 'true' THEN
      IF bounds->>'startDate' IS NULL OR bounds->>'endDate' IS NULL
        OR bounds->>'startDate' !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$' OR bounds->>'endDate' !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$' THEN
        RAISE EXCEPTION 'Invalid AI period';
      END IF;
      start_date:=(bounds->>'startDate')::DATE; end_date:=(bounds->>'endDate')::DATE;
      IF end_date<start_date OR end_date-start_date>365 THEN RAISE EXCEPTION 'AI periods must cover at most one year'; END IF;
    ELSIF jsonb_array_length(periods)<>1 OR (cardinality(p_terms)=0 AND (bounds->>'summaryOnly' IS DISTINCT FROM 'true' OR p_details)) THEN
      RAISE EXCEPTION 'All-time reads require service keywords or category summaries';
    END IF;
    WITH filtered AS MATERIALIZED (
      SELECT t.*,COALESCE(c.name,CASE WHEN t.type='income' THEN 'General Income' WHEN t.type='expense' THEN 'General Expense' ELSE 'Uncategorised' END) category_name,
        a.name account_name FROM public.transactions t
      LEFT JOIN public.categories c ON c.id=t.category_id AND c.organization_id=t.organization_id
      JOIN public.payment_accounts a ON a.id=t.account_id AND a.organization_id=t.organization_id
      WHERE t.organization_id=shop AND t.status='active'
        AND (start_date IS NULL OR t.business_date>=start_date) AND (end_date IS NULL OR t.business_date<=end_date)
        AND (cardinality(p_terms)=0 OR EXISTS(SELECT 1 FROM unnest(p_terms) term
          WHERE strpos(lower(COALESCE(c.name,'')||' '||COALESCE(t.note,'')||' '||COALESCE(t.raw_text,'')),lower(term))>0))
    ), income_categories AS (
      SELECT category_name,sum(amount_paisa) total,count(*) entries FROM filtered WHERE type='income' GROUP BY category_name
    ), bounded_details AS (
      SELECT business_date,type,amount_paisa,category_name,account_name,left(COALESCE(NULLIF(note,''),raw_text,''),160) note,
        device_entry_time,id FROM filtered ORDER BY device_entry_time DESC,id DESC LIMIT 50
    ) SELECT jsonb_build_object(
      'startDate',COALESCE(start_date,min(business_date)),'endDate',COALESCE(end_date,max(business_date)),
      'allTime',start_date IS NULL,'keywordMatch',cardinality(p_terms)>0,'transaction_count',count(*)::TEXT,
      'income_paisa',COALESCE(sum(amount_paisa) FILTER(WHERE type='income'),0)::TEXT,
      'expense_paisa',COALESCE(sum(amount_paisa) FILTER(WHERE type='expense'),0)::TEXT,
      'net_profit_paisa',(COALESCE(sum(amount_paisa) FILTER(WHERE type='income'),0)-COALESCE(sum(amount_paisa) FILTER(WHERE type='expense'),0))::TEXT,
      'capital_in_paisa',COALESCE(sum(amount_paisa) FILTER(WHERE type='capital_in'),0)::TEXT,
      'withdrawal_paisa',COALESCE(sum(amount_paisa) FILTER(WHERE type='withdrawal'),0)::TEXT,
      'adjustment_in_paisa',COALESCE(sum(amount_paisa) FILTER(WHERE type='adjustment' AND adjustment_dir='in'),0)::TEXT,
      'adjustment_out_paisa',COALESCE(sum(amount_paisa) FILTER(WHERE type='adjustment' AND adjustment_dir='out'),0)::TEXT,
      'incomeCategories',COALESCE((SELECT jsonb_agg(jsonb_build_object('name',left(category_name,100),'amount_paisa',total::TEXT,'entry_count',entries::TEXT) ORDER BY total DESC,category_name)
        FROM (SELECT * FROM income_categories ORDER BY total DESC,category_name LIMIT 20) categories),'[]'),
      'categoriesComplete',(SELECT count(*)<=20 FROM income_categories),
      'details',CASE WHEN p_details THEN COALESCE((SELECT jsonb_agg(jsonb_build_object('date',business_date,'type',type,'amount_paisa',amount_paisa::TEXT,
        'category',left(category_name,100),'account',left(account_name,100),'note',note) ORDER BY device_entry_time DESC,id DESC) FROM bounded_details),'[]') ELSE '[]'::JSONB END,
      'detailsRequested',p_details,'detailsComplete',NOT p_details OR count(*)<=50
    ) INTO period_result FROM filtered;
    result:=result||jsonb_build_array(period_result);
  END LOOP;
  IF p_balances THEN
    SELECT count(*) INTO account_count FROM public.payment_accounts WHERE organization_id=shop AND is_active;
    SELECT COALESCE(jsonb_agg(jsonb_build_object('name',left(name,100),'type',type,'balance_paisa',balance_paisa::TEXT) ORDER BY name,id),'[]')
    INTO accounts FROM (SELECT * FROM public.payment_accounts WHERE organization_id=shop AND is_active ORDER BY name,id LIMIT 100) a;
  END IF;
  RETURN jsonb_build_object('source','authorized_cashbook_snapshot','asOf',statement_timestamp(),'currency','PKR',
    'businessDate',(statement_timestamp() AT TIME ZONE (SELECT COALESCE(timezone,'Asia/Karachi') FROM public.organizations WHERE id=shop))::DATE,
    'periods',result,'searchTerms',p_terms,'accounts',accounts,'accountsComplete',account_count<=100);
END;
$$;
CREATE FUNCTION public.ledger_mate_snapshot(p_request UUID,p_periods JSONB,p_terms TEXT[] DEFAULT '{}',p_balances BOOLEAN DEFAULT false,p_details BOOLEAN DEFAULT false)
RETURNS JSONB LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
  SELECT private.ledger_mate_snapshot(p_request,p_periods,p_terms,p_balances,p_details);
$$;
REVOKE ALL ON FUNCTION private.ledger_mate_snapshot(UUID,JSONB,TEXT[],BOOLEAN,BOOLEAN),public.ledger_mate_snapshot(UUID,JSONB,TEXT[],BOOLEAN,BOOLEAN) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.ledger_mate_snapshot(UUID,JSONB,TEXT[],BOOLEAN,BOOLEAN),public.ledger_mate_snapshot(UUID,JSONB,TEXT[],BOOLEAN,BOOLEAN) TO authenticated;

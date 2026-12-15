SET LOCAL lock_timeout = '5s';

CREATE TABLE private.ledgermate_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  finished_at timestamptz
);
ALTER TABLE private.ledgermate_requests ENABLE ROW LEVEL SECURITY;
CREATE INDEX ledgermate_requests_shop_time ON private.ledgermate_requests(organization_id,started_at);
CREATE INDEX ledgermate_requests_user_time ON private.ledgermate_requests(actor_id,started_at);

CREATE FUNCTION private.begin_ledgermate_request(p_periods jsonb,p_balances boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=auth.uid(); shop uuid:=private.cashbook_manager_shop(); shop_today date;
  day_start timestamptz; minute_ago timestamptz; request_id uuid; period jsonb; report jsonb;
  periods jsonb:='[]'::jsonb; balances jsonb:='null'::jsonb;
BEGIN
  IF jsonb_typeof(p_periods) IS DISTINCT FROM 'array' OR jsonb_array_length(p_periods)>3 THEN
    RAISE EXCEPTION 'Choose up to three valid report periods' USING ERRCODE='22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ledgermate:'||actor::text,0));
  PERFORM pg_advisory_xact_lock(hashtextextended('ledgermate-shop:'||shop::text,0));
  minute_ago:=clock_timestamp()-interval '1 minute';
  SELECT (clock_timestamp() AT TIME ZONE coalesce(nullif(timezone,''),'Asia/Karachi'))::date,
    date_trunc('day',clock_timestamp(),coalesce(nullif(timezone,''),'Asia/Karachi'))
  INTO shop_today,day_start FROM public.organizations WHERE id=shop;

  IF EXISTS (SELECT FROM private.ledgermate_requests WHERE actor_id=actor AND finished_at IS NULL
      AND started_at>=clock_timestamp()-interval '2 minutes')
     OR (SELECT count(*) FROM private.ledgermate_requests WHERE actor_id=actor AND started_at>=minute_ago)>=10
     OR (SELECT count(*) FROM private.ledgermate_requests WHERE organization_id=shop AND started_at>=day_start)>=200 THEN
    RAISE EXCEPTION 'LedgerMate is busy or the request limit was reached' USING ERRCODE='PT429';
  END IF;
  DELETE FROM private.ledgermate_requests WHERE organization_id=shop AND started_at<day_start-interval '2 days';

  FOR period IN SELECT value FROM jsonb_array_elements(p_periods) LOOP
    IF coalesce(period->>'startDate','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
       OR coalesce(period->>'endDate','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
       OR (period->>'startDate')::date>(period->>'endDate')::date
       OR (period->>'startDate')::date>shop_today THEN
      RAISE EXCEPTION 'Choose a valid shop date range' USING ERRCODE='22023';
    END IF;
    report:=private.cashbook_report_values(shop,jsonb_build_object(
      'startDate',period->>'startDate','endDate',least((period->>'endDate')::date,shop_today)),'month');
    periods:=periods||jsonb_build_array(jsonb_build_object('range',report->'range','totals',
      (SELECT jsonb_object_agg(key,value::text) FROM jsonb_each(report->'totals'))));
  END LOOP;
  IF p_balances THEN
    SELECT jsonb_build_object('active_balance_paisa',coalesce(sum(balance_paisa),0)::text,'account_count',count(*))
      INTO balances FROM public.payment_accounts WHERE organization_id=shop AND is_active;
  END IF;
  INSERT INTO private.ledgermate_requests(organization_id,actor_id) VALUES(shop,actor) RETURNING id INTO request_id;
  RETURN jsonb_build_object('requestId',request_id,'context',jsonb_build_object(
    'businessDate',shop_today,'periods',periods,'balances',balances));
END $$;

CREATE FUNCTION private.finish_ledgermate_request(p_request uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE private.ledgermate_requests SET finished_at=clock_timestamp()
  WHERE id=p_request AND actor_id=(SELECT auth.uid()) AND finished_at IS NULL
$$;
CREATE FUNCTION public.ledgermate_available()
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT private.cashbook_manager_shop() IS NOT NULL
$$;
CREATE FUNCTION public.begin_ledgermate_request(p_periods jsonb,p_balances boolean)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT private.begin_ledgermate_request(p_periods,p_balances)
$$;
CREATE FUNCTION public.finish_ledgermate_request(p_request uuid)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT private.finish_ledgermate_request(p_request)
$$;
REVOKE ALL ON FUNCTION private.begin_ledgermate_request(jsonb,boolean),private.finish_ledgermate_request(uuid),
  public.ledgermate_available(),public.begin_ledgermate_request(jsonb,boolean),public.finish_ledgermate_request(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.begin_ledgermate_request(jsonb,boolean),private.finish_ledgermate_request(uuid),
  public.ledgermate_available(),public.begin_ledgermate_request(jsonb,boolean),public.finish_ledgermate_request(uuid) TO authenticated;

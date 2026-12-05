CREATE TABLE public.finance_ai_daily (
  organization_id UUID NOT NULL REFERENCES public.organizations(id), day DATE NOT NULL,
  requests INTEGER NOT NULL DEFAULT 0, reserved_units BIGINT NOT NULL DEFAULT 0, PRIMARY KEY(organization_id,day)
);
CREATE TABLE public.finance_ai_hourly (
  organization_id UUID NOT NULL REFERENCES public.organizations(id), hour TIMESTAMPTZ NOT NULL,
  requests INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(organization_id,hour)
);
CREATE TABLE public.finance_ai_user_daily (
  organization_id UUID NOT NULL REFERENCES public.organizations(id), user_id UUID NOT NULL, day DATE NOT NULL,
  requests INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(organization_id,user_id,day)
);
ALTER TABLE public.finance_ai_daily ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_ai_hourly ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_ai_user_daily ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.finance_ai_daily,public.finance_ai_hourly,public.finance_ai_user_daily FROM PUBLIC,anon,authenticated;

CREATE FUNCTION private.finance_ai_shop()
RETURNS UUID LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE shop UUID;
BEGIN
  SELECT p.organization_id INTO shop FROM public.profiles p WHERE p.id=auth.uid();
  PERFORM private.finance_actor(shop,'FINANCE');
  RETURN shop;
END;
$$;
CREATE FUNCTION private.finance_ai_reserve(units INTEGER)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE shop UUID:=private.finance_ai_shop(); usage_day DATE:=(now() AT TIME ZONE 'Asia/Karachi')::DATE;
  usage_hour TIMESTAMPTZ:=date_trunc('hour',now()); daily public.finance_ai_daily; hourly public.finance_ai_hourly; individual public.finance_ai_user_daily;
BEGIN
  IF units IS NULL OR units NOT BETWEEN 1 AND 250000 THEN RAISE EXCEPTION 'AI request exceeds the supported allowance'; END IF;
  PERFORM 1 FROM public.organizations WHERE id=shop FOR KEY SHARE;
  PERFORM private.finance_actor(shop,'FINANCE');
  INSERT INTO public.finance_ai_daily VALUES(shop,usage_day,0,0) ON CONFLICT DO NOTHING;
  SELECT * INTO daily FROM public.finance_ai_daily d WHERE d.organization_id=shop AND d.day=usage_day FOR UPDATE;
  INSERT INTO public.finance_ai_hourly VALUES(shop,usage_hour,0) ON CONFLICT DO NOTHING;
  SELECT * INTO hourly FROM public.finance_ai_hourly h WHERE h.organization_id=shop AND h.hour=usage_hour FOR UPDATE;
  INSERT INTO public.finance_ai_user_daily VALUES(shop,auth.uid(),usage_day,0) ON CONFLICT DO NOTHING;
  SELECT * INTO individual FROM public.finance_ai_user_daily d WHERE d.organization_id=shop AND d.user_id=auth.uid() AND d.day=usage_day FOR UPDATE;
  IF daily.requests>=30 OR daily.reserved_units+units>500000 OR hourly.requests>=8 OR individual.requests>=15 THEN
    RAISE EXCEPTION 'AI usage allowance reached; wait before trying again'; END IF;
  UPDATE public.finance_ai_daily d SET requests=d.requests+1,reserved_units=d.reserved_units+units WHERE d.organization_id=shop AND d.day=usage_day;
  UPDATE public.finance_ai_hourly h SET requests=h.requests+1 WHERE h.organization_id=shop AND h.hour=usage_hour;
  UPDATE public.finance_ai_user_daily d SET requests=d.requests+1 WHERE d.organization_id=shop AND d.user_id=auth.uid() AND d.day=usage_day;
END;
$$;
CREATE FUNCTION private.finance_ai_context(periods JSONB)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE shop UUID:=private.finance_ai_shop(); today DATE:=(now() AT TIME ZONE 'Asia/Karachi')::DATE;
  settings public.finance_settings; entry JSONB; requested JSONB:=periods; result JSONB:='[]'; snapshot JSONB; totals JSONB;
  since DATE; until DATE; amounts JSONB; balance BIGINT; count BIGINT;
BEGIN
  IF jsonb_typeof(requested) IS DISTINCT FROM 'array' OR jsonb_array_length(requested)>3 THEN RAISE EXCEPTION 'Use at most three explicit report periods'; END IF;
  IF jsonb_array_length(requested)=0 THEN requested:=jsonb_build_array(jsonb_build_object('from',today,'to',today)); END IF;
  SELECT * INTO settings FROM public.finance_settings WHERE organization_id=shop;
  FOR entry IN SELECT * FROM jsonb_array_elements(requested) LOOP
    since:=(entry->>'from')::DATE; until:=least((entry->>'to')::DATE,today);
    IF since IS NULL OR entry->>'to' IS NULL OR since>until OR until-since>366 THEN RAISE EXCEPTION 'Choose a bounded period through today'; END IF;
    IF settings.state='ACTIVE' THEN
      IF until<settings.cutover_date THEN snapshot:=jsonb_build_object('unavailable',true,'reason','Requested dates precede these books','availableFrom',settings.cutover_date);
      ELSE
        snapshot:=private.finance_report(shop,greatest(since,settings.cutover_date),until);
        SELECT COALESCE(jsonb_agg(jsonb_build_object('code',a->>'code','name',left(a->>'name',160),'kind',a->>'kind',
          'balanceMinor',a->>'balanceMinor','movementMinor',a->>'movementMinor')),'[]') INTO amounts FROM jsonb_array_elements(snapshot->'trialBalance') a;
        totals:=jsonb_build_object('profitMinor',snapshot->>'profitMinor');
        snapshot:=jsonb_build_object('basis','ACCRUAL','totals',totals,'accounts',amounts,'provisional',snapshot->'provisional',
          'uncheckedDayCount',jsonb_array_length(snapshot->'uncheckedDays'),'reconciliation',snapshot->'reconciliation',
          'availableFrom',settings.cutover_date,'completeRequestedRange',since>=settings.cutover_date);
      END IF;
    ELSE
      SELECT jsonb_build_object('incomeMinor',COALESCE(sum(t.amount_paisa) FILTER(WHERE t.type::TEXT='income'),0)::TEXT,
        'expenseMinor',COALESCE(sum(t.amount_paisa) FILTER(WHERE t.type::TEXT='expense'),0)::TEXT,
        'cashbookNetMinor',(COALESCE(sum(t.amount_paisa) FILTER(WHERE t.type::TEXT='income'),0)-COALESCE(sum(t.amount_paisa) FILTER(WHERE t.type::TEXT='expense'),0))::TEXT,
        'capitalMinor',COALESCE(sum(t.amount_paisa) FILTER(WHERE t.type::TEXT='capital_in'),0)::TEXT,
        'drawingsMinor',COALESCE(sum(t.amount_paisa) FILTER(WHERE t.type::TEXT='withdrawal'),0)::TEXT),count(*) INTO totals,count
        FROM public.transactions t WHERE t.organization_id=shop AND t.business_date BETWEEN since AND until AND t.status::TEXT='active';
      SELECT COALESCE(sum(balance_paisa),0)::BIGINT INTO balance FROM public.payment_accounts WHERE organization_id=shop;
      snapshot:=jsonb_build_object('basis','HISTORICAL_CASHBOOK','totals',totals,'entryCount',count,'currentPaymentBalanceMinor',balance::TEXT,
        'limitations','Cashbook income minus expense is not accrual profit. Inventory, AR/AP and equipment are unavailable. Device-only pending work is excluded.');
    END IF;
    result:=result||jsonb_build_array(snapshot||jsonb_build_object('from',since,'to',until));
  END LOOP;
  RETURN jsonb_build_object('source','SERVER_DATABASE','asOf',now(),'currency','PKR','periods',result,
    'limitations','No customer documents, identity numbers, free-text notes or device drafts are supplied. No model writes are enabled.');
END;
$$;
CREATE FUNCTION public.finance_ai_context(p_periods JSONB DEFAULT '[]')
RETURNS JSONB LANGUAGE sql STABLE SET search_path='' AS $$ SELECT private.finance_ai_context(p_periods); $$;
CREATE FUNCTION public.finance_ai_reserve(p_units INTEGER)
RETURNS VOID LANGUAGE sql SET search_path='' AS $$ SELECT private.finance_ai_reserve(p_units); $$;
REVOKE ALL ON FUNCTION private.finance_ai_shop(),private.finance_ai_context(JSONB),private.finance_ai_reserve(INTEGER),public.finance_ai_context(JSONB),public.finance_ai_reserve(INTEGER) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.finance_ai_context(JSONB),private.finance_ai_reserve(INTEGER),public.finance_ai_context(JSONB),public.finance_ai_reserve(INTEGER) TO authenticated;

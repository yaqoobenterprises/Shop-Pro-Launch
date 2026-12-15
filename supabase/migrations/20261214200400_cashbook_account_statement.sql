SET LOCAL lock_timeout = '5s';
CREATE INDEX account_ledger_statement_order ON public.account_ledger_entries
  (organization_id,account_id,created_at DESC,id DESC);
CREATE FUNCTION public.cashbook_account_statement(p_account uuid,p_revision text DEFAULT NULL,
  p_cursor jsonb DEFAULT NULL,p_limit integer DEFAULT 50)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE shop uuid:=public.get_auth_org_id(); revision text:=private.cashbook_revision();
  cap integer:=least(200,greatest(1,coalesce(p_limit,50))); balance bigint; result jsonb;
BEGIN
  IF p_revision IS NOT NULL AND p_revision<>revision THEN RAISE EXCEPTION 'Cash Book changed' USING ERRCODE='PT409'; END IF;
  IF p_cursor IS NOT NULL AND (p_revision IS NULL OR p_cursor->>'time' IS NULL OR p_cursor->>'id' IS NULL) THEN
    RAISE EXCEPTION 'A cursor requires time, ID and revision' USING ERRCODE='22023';
  END IF;
  SELECT balance_paisa INTO balance FROM public.payment_accounts WHERE organization_id=shop AND id=p_account;
  IF NOT FOUND THEN RAISE EXCEPTION 'Account is unavailable' USING ERRCODE='42501'; END IF;
  WITH matching AS MATERIALIZED (
    SELECT l.id,l.created_at,to_jsonb(l)-'created_by'-'balance_after_paisa' AS row
    FROM public.account_ledger_entries l WHERE l.organization_id=shop AND l.account_id=p_account
      AND (p_cursor IS NULL OR (l.created_at,l.id)<((p_cursor->>'time')::timestamptz,(p_cursor->>'id')::uuid))
    ORDER BY l.created_at DESC,l.id DESC LIMIT cap+1
  ), page AS MATERIALIZED (SELECT * FROM matching ORDER BY created_at DESC,id DESC LIMIT cap)
  SELECT jsonb_build_object('organizationId',shop,'revision',revision,'asOf',statement_timestamp(),'balancePaisa',balance,
    'movementTotal',CASE WHEN p_cursor IS NULL THEN
      (SELECT coalesce(sum(amount_paisa),0)::text FROM public.account_ledger_entries WHERE organization_id=shop AND account_id=p_account) END,
    'records',coalesce((SELECT jsonb_agg(row ORDER BY created_at DESC,id DESC) FROM page),'[]'::jsonb),
    'next',CASE WHEN (SELECT count(*) FROM matching)>cap THEN
      (SELECT jsonb_build_object('time',created_at,'id',id) FROM page ORDER BY created_at,id LIMIT 1) END)
  INTO result;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.cashbook_account_statement(uuid,text,jsonb,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.cashbook_account_statement(uuid,text,jsonb,integer) TO authenticated;

DO $$
DECLARE tab text;
BEGIN
  IF EXISTS (SELECT FROM pg_publication WHERE pubname='supabase_realtime' AND NOT puballtables) THEN
    FOREACH tab IN ARRAY ARRAY['transactions','payment_accounts'] LOOP
      IF NOT EXISTS (SELECT FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename=tab) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I',tab);
      END IF;
    END LOOP;
  END IF;
END $$;

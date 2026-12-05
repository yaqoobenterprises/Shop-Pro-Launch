-- One stable server snapshot replaces offset paging for complete legacy reads.
CREATE FUNCTION private.legacy_transaction_snapshot(shop UUID,filters JSONB)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result JSONB; total BIGINT; rows JSONB; term TEXT:=lower(btrim(COALESCE(filters->>'searchQuery','')));
BEGIN
  PERFORM private.finance_actor(shop,'WRITE');
  IF jsonb_typeof(filters) IS DISTINCT FROM 'object' OR octet_length(filters::TEXT)>4096 OR length(term)>200 THEN RAISE EXCEPTION 'Invalid history filter'; END IF;
  IF filters->>'startDate' IS NOT NULL AND filters->>'startDate'!~'^\d{4}-\d{2}-\d{2}$' THEN RAISE EXCEPTION 'Use an ISO start date'; END IF;
  IF filters->>'endDate' IS NOT NULL AND filters->>'endDate'!~'^\d{4}-\d{2}-\d{2}$' THEN RAISE EXCEPTION 'Use an ISO end date'; END IF;
  IF filters->>'type' IS NOT NULL AND filters->>'type' NOT IN ('all','income','expense','capital_in','withdrawal','adjustment','investment') THEN RAISE EXCEPTION 'Unknown history entry type'; END IF;
  IF filters->>'status' IS NOT NULL AND filters->>'status' NOT IN ('all','active','voided') THEN RAISE EXCEPTION 'Unknown history status'; END IF;
  WITH filtered AS MATERIALIZED (
    SELECT t.*,c.name category_name,a.name account_name FROM public.transactions t
      LEFT JOIN public.categories c ON c.id=t.category_id AND (c.organization_id=shop OR c.organization_id IS NULL)
      LEFT JOIN public.payment_accounts a ON a.id=t.account_id AND a.organization_id=shop
    WHERE t.organization_id=shop AND (filters->>'startDate' IS NULL OR t.business_date>=(filters->>'startDate')::DATE)
      AND (filters->>'endDate' IS NULL OR t.business_date<=(filters->>'endDate')::DATE)
      AND (filters->>'type' IS NULL OR filters->>'type'='all' OR t.type::TEXT=filters->>'type')
      AND (filters->>'status' IS NULL OR filters->>'status'='all' OR t.status::TEXT=filters->>'status')
      AND (filters->>'categoryId' IS NULL OR filters->>'categoryId'='all' OR t.category_id=(filters->>'categoryId')::UUID)
      AND (term='' OR strpos(lower(t.raw_text),term)>0 OR strpos(lower(COALESCE(t.note,'')),term)>0)
  ) SELECT (SELECT count(*) FROM filtered),COALESCE((SELECT jsonb_agg(to_jsonb(row)||jsonb_build_object('amount_paisa',row.amount_paisa::TEXT)
      ORDER BY row.device_entry_time DESC,row.id DESC) FROM (SELECT * FROM filtered ORDER BY device_entry_time DESC,id DESC LIMIT 50000) row),'[]')
    INTO total,rows;
  IF total>50000 OR octet_length(rows::TEXT)>16777216 THEN RAISE EXCEPTION 'History snapshot is too large; choose a narrower date range in Entries'; END IF;
  result:=jsonb_build_object('source','CLOUD','scope','SHOP_LEGACY','asOf',now(),'complete',true,'totalCount',total::TEXT,'rows',rows);
  RETURN result;
END;
$$;
CREATE FUNCTION public.legacy_transaction_snapshot(p_org UUID,p_filter JSONB DEFAULT '{}')
RETURNS JSONB LANGUAGE sql STABLE SET search_path='' AS $$ SELECT private.legacy_transaction_snapshot(p_org,p_filter); $$;
REVOKE ALL ON FUNCTION private.legacy_transaction_snapshot(UUID,JSONB),public.legacy_transaction_snapshot(UUID,JSONB) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.legacy_transaction_snapshot(UUID,JSONB),public.legacy_transaction_snapshot(UUID,JSONB) TO authenticated;

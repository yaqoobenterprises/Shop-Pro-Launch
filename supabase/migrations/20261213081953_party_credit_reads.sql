SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
CREATE FUNCTION private.party_read(shop UUID,query JSONB) RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE c public.party_contacts; rows JSONB; documents JSONB; payments JSONB; summary JSONB; more BOOLEAN;
  documents_more BOOLEAN; payments_more BOOLEAN; cursor JSONB; filter TEXT:=lower(btrim(COALESCE(query->>'search','')));
  party_kind TEXT:=COALESCE(query->>'kind','CUSTOMER'); state TEXT:=COALESCE(query->>'state','active');
  scope TEXT:=COALESCE(query->>'scope','all');
BEGIN
  IF private.party_role(shop) IS NULL THEN RAISE EXCEPTION 'Active owner or manager access required'; END IF;
  IF query IS NULL OR jsonb_typeof(query)<>'object' OR length(filter)>100 OR party_kind NOT IN ('CUSTOMER','SUPPLIER')
    OR state NOT IN ('active','archived') OR scope NOT IN ('all','unpaid','overdue') THEN RAISE EXCEPTION 'Invalid customer or supplier filter'; END IF;
  IF COALESCE((query->>'accounts')::BOOLEAN,false) THEN
    IF (SELECT count(*) FROM public.payment_accounts WHERE organization_id=shop AND is_active)>200 THEN RAISE EXCEPTION 'Too many active payment accounts; archive unused accounts first'; END IF;
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id',id,'name',name,'is_default',is_default,'balanceMinor',balance_paisa::TEXT) ORDER BY name,id),'[]') INTO rows
      FROM public.payment_accounts WHERE organization_id=shop AND is_active;
    RETURN rows;
  END IF;
  IF query ? 'partyId' THEN
    SELECT * INTO c FROM public.party_contacts WHERE organization_id=shop AND id=(query->>'partyId')::UUID;
    IF NOT FOUND THEN RAISE EXCEPTION 'Customer or supplier not found'; END IF;
    SELECT COALESCE(jsonb_agg(row ORDER BY created_at DESC,id DESC) FILTER(WHERE position<=50),'[]'),count(*)>50 INTO documents,documents_more FROM (
      SELECT d.id,d.created_at,row_number() OVER(ORDER BY d.created_at DESC,d.id DESC) position,
        jsonb_build_object('id',d.id,'kind',d.kind,'amountMinor',d.amount_minor::TEXT,'remainingMinor',d.remaining_minor::TEXT,
          'date',d.business_date,'dueDate',d.due_date,'reference',d.reference,'note',d.note,'createdAt',d.created_at,
          'voidedAt',d.voided_at,'voidReason',d.void_reason) row
      FROM private.party_document_balances d WHERE organization_id=shop AND party_id=c.id
        AND (query->'documentsAfter' IS NULL OR (d.created_at,d.id)<((query->'documentsAfter'->>'at')::TIMESTAMPTZ,(query->'documentsAfter'->>'id')::UUID))
      ORDER BY d.created_at DESC,d.id DESC LIMIT 51
    ) bounded;
    SELECT COALESCE(jsonb_agg(row ORDER BY created_at DESC,id DESC) FILTER(WHERE position<=50),'[]'),count(*)>50 INTO payments,payments_more FROM (
      SELECT p.id,p.created_at,row_number() OVER(ORDER BY p.created_at DESC,p.id DESC) position,
        jsonb_build_object('id',p.id,'amountMinor',p.amount_minor::TEXT,'remainingMinor',p.remaining_minor::TEXT,'opening',p.opening,
          'date',p.business_date,'reference',p.reference,'note',p.note,'accountName',a.name,'accountId',p.account_id,
          'createdAt',p.created_at,'voidedAt',p.voided_at,'voidReason',p.void_reason) row
      FROM private.party_payment_balances p LEFT JOIN public.payment_accounts a ON a.organization_id=p.organization_id AND a.id=p.account_id
      WHERE p.organization_id=shop AND p.party_id=c.id
        AND (query->'paymentsAfter' IS NULL OR (p.created_at,p.id)<((query->'paymentsAfter'->>'at')::TIMESTAMPTZ,(query->'paymentsAfter'->>'id')::UUID))
      ORDER BY p.created_at DESC,p.id DESC LIMIT 51
    ) bounded;
    summary:=private.party_contact_json(c);
    RETURN jsonb_build_object('contact',summary,'summary',summary,'documents',documents,'payments',payments,
      'documentsMore',documents_more,'paymentsMore',payments_more,
      'documentsCursor',CASE WHEN documents_more THEN jsonb_build_object('at',documents->49->>'createdAt','id',documents->49->>'id') END,
      'paymentsCursor',CASE WHEN payments_more THEN jsonb_build_object('at',payments->49->>'createdAt','id',payments->49->>'id') END,'asOf',now());
  END IF;
  WITH contacts AS MATERIALIZED (
    SELECT id,lower(name) sort_name,private.party_contact_json(p) row FROM public.party_contacts p
      WHERE organization_id=shop AND p.kind=party_kind AND active=(state='active')
        AND (filter='' OR strpos(lower(name||' '||phone),filter)>0)
        AND (query->'after' IS NULL OR (lower(name),id)>(query->'after'->>'name',(query->'after'->>'id')::UUID))
  ), bounded AS (
    SELECT *,row_number() OVER(ORDER BY sort_name,id) position FROM contacts
      WHERE scope='all' OR (scope='unpaid' AND (row->>'dueMinor')::NUMERIC>0) OR (scope='overdue' AND (row->>'overdueMinor')::NUMERIC>0)
      ORDER BY sort_name,id LIMIT 101
  ) SELECT COALESCE(jsonb_agg(row ORDER BY sort_name,id) FILTER(WHERE position<=100),'[]'),count(*)>100 INTO rows,more FROM bounded;
  SELECT jsonb_build_object('contacts',count(*)::TEXT,
    'dueMinor',COALESCE(sum((value->>'dueMinor')::NUMERIC),0)::TEXT,
    'advanceMinor',COALESCE(sum((value->>'advanceMinor')::NUMERIC),0)::TEXT,
    'overdueMinor',COALESCE(sum((value->>'overdueMinor')::NUMERIC),0)::TEXT) INTO summary
    FROM (SELECT private.party_contact_json(p) value FROM public.party_contacts p WHERE organization_id=shop AND p.kind=party_kind AND active) all_active;
  IF more THEN cursor:=jsonb_build_object('name',lower(rows->99->>'name'),'id',rows->99->>'id'); END IF;
  RETURN jsonb_build_object('rows',rows,'hasMore',more,'cursor',cursor,'summary',summary,'asOf',now());
END $$;
CREATE FUNCTION public.party_read(p_org UUID,p_query JSONB DEFAULT '{}') RETURNS JSONB
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$ SELECT private.party_read(p_org,p_query); $$;
REVOKE ALL ON FUNCTION private.party_read(UUID,JSONB),public.party_read(UUID,JSONB) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.party_read(UUID,JSONB),public.party_read(UUID,JSONB) TO authenticated;

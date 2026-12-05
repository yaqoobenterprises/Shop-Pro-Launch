CREATE FUNCTION private.finance_workspace(shop UUID, section TEXT, query JSONB DEFAULT '{}')
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor UUID; member_role TEXT; result JSONB; rows JSONB; page_size INTEGER;
  after_id UUID:=(query->>'afterId')::UUID; needle TEXT:=COALESCE(query->>'search',''); target UUID:=(query->>'id')::UUID;
  supplier_filter BOOLEAN:=COALESCE((query->>'supplier')::BOOLEAN,false); doc public.finance_documents;
BEGIN
  actor:=private.finance_actor(shop,'WRITE'); member_role:=private.get_org_role(shop);
  page_size:=least(greatest(COALESCE((query->>'limit')::INTEGER,50),1),100);
  IF length(needle)>100 THEN RAISE EXCEPTION 'Search is too long'; END IF;
  IF section='STATUS' THEN
    SELECT jsonb_build_object('state',state,'cutoverDate',cutover_date,'fiscalStartMonth',fiscal_start_month,
      'currency',currency,'timezone',timezone) INTO result FROM public.finance_settings WHERE organization_id=shop;
    result:=COALESCE(result,jsonb_build_object('state','NOT_CONFIGURED'));
    RETURN result||jsonb_build_object('source','CLOUD','asOf',now(),'role',member_role);
  ELSIF section='ACCOUNTS' THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id',a.id,'code',a.code,'name',a.name,'kind',a.kind,'payment',a.payment,'paymentKind',a.payment_kind,'active',a.active) ORDER BY a.code),'[]')
      INTO rows FROM public.finance_accounts a WHERE a.organization_id=shop AND (member_role<>'CASHIER' OR a.payment);
  ELSIF section='ITEMS' THEN
    SELECT COALESCE(jsonb_agg(data ORDER BY id),'[]') INTO rows FROM (
      SELECT i.id,jsonb_build_object('id',i.id,'name',i.name,'kind',i.kind,'unit',i.unit,'packQuantity',i.pack_quantity::TEXT,
        'priceMinor',i.price_paisa::TEXT,'quantity',i.quantity::TEXT,'lowStock',i.low_stock::TEXT,'tonerLevel',i.toner_level,
        'lastReplaced',i.last_replaced,'active',i.active,'version',i.version)||CASE WHEN member_role<>'CASHIER'
          THEN jsonb_build_object('valueMinor',i.value_paisa::TEXT) ELSE '{}'::JSONB END data
      FROM public.finance_items i WHERE i.organization_id=shop AND (after_id IS NULL OR i.id>after_id)
        AND (query->>'includeInactive'='true' OR i.active) AND i.name ILIKE '%'||needle||'%' ORDER BY i.id LIMIT page_size+1) page;
  ELSIF section='PARTIES' THEN
    IF supplier_filter THEN PERFORM private.finance_actor(shop,'FINANCE'); END IF;
    SELECT COALESCE(jsonb_agg(data ORDER BY id),'[]') INTO rows FROM (
      SELECT p.id,jsonb_build_object('id',p.id,'name',p.name,'customer',p.customer,'supplier',p.supplier,'phone',p.phone,
        'termsDays',p.terms_days,'active',p.active,'version',p.version) data FROM public.finance_parties p
      WHERE p.organization_id=shop AND (after_id IS NULL OR p.id>after_id) AND (query->>'includeInactive'='true' OR p.active)
        AND (CASE WHEN supplier_filter THEN p.supplier ELSE p.customer END) AND p.name ILIKE '%'||needle||'%' ORDER BY p.id LIMIT page_size+1) page;
  ELSIF section='JOBS' THEN
    SELECT COALESCE(jsonb_agg(data ORDER BY id),'[]') INTO rows FROM (
      SELECT j.id,jsonb_build_object('id',j.id,'partyId',j.party_id,'title',j.title,'status',j.status,'dueDate',j.due_date,
        'notes',j.notes,'version',j.version,'createdAt',j.created_at) data FROM public.finance_jobs j
      WHERE j.organization_id=shop AND (after_id IS NULL OR j.id>after_id) AND j.title ILIKE '%'||needle||'%'
        AND (query->>'status' IS NULL OR j.status=query->>'status') ORDER BY j.id LIMIT page_size+1) page;
  ELSIF section IN ('DOCUMENTS','OPEN_INVOICES') THEN
    IF supplier_filter THEN PERFORM private.finance_actor(shop,'FINANCE'); END IF;
    SELECT COALESCE(jsonb_agg(data ORDER BY created_at DESC,id DESC),'[]') INTO rows FROM (
      SELECT d.id,d.created_at,jsonb_build_object('id',d.id,'number',d.number,'kind',d.kind,'businessDate',d.business_date,'dueDate',d.due_date,
        'partyId',d.party_id,'referenceId',d.reference_id,'jobId',d.job_id,'totalMinor',d.total_paisa::TEXT,
        'outstandingMinor',private.finance_outstanding(d.id)::TEXT,'reversed',EXISTS(SELECT 1 FROM public.finance_documents r
          WHERE r.organization_id=shop AND r.kind='REVERSAL' AND r.reference_id=COALESCE(CASE WHEN d.kind IN ('AGENCY_AP','OPENING_AR','OPENING_AP') THEN d.reference_id END,d.id)),
        'createdAt',d.created_at) data FROM public.finance_documents d
      WHERE d.organization_id=shop AND (after_id IS NULL OR (d.created_at,d.id)<(SELECT cursor.created_at,cursor.id FROM public.finance_documents cursor WHERE cursor.organization_id=shop AND cursor.id=after_id)) AND d.number ILIKE '%'||needle||'%'
        AND (member_role<>'CASHIER' OR d.kind IN ('SALE','RECEIPT','AGENCY','SALE_RETURN','AGENCY_REFUND','EXPENSE','STOCK_USE','CASH_COUNT','DAY_CHECK'))
        AND (query->>'partyId' IS NULL OR d.party_id=(query->>'partyId')::UUID)
        AND (query->>'from' IS NULL OR d.business_date>=(query->>'from')::DATE)
        AND (query->>'to' IS NULL OR d.business_date<=(query->>'to')::DATE)
        AND (section<>'OPEN_INVOICES' OR ((CASE WHEN supplier_filter THEN d.kind IN ('PURCHASE','ASSET_PURCHASE','OPENING_AP','AGENCY_AP')
          ELSE d.kind IN ('SALE','AGENCY','OPENING_AR') END) AND private.finance_outstanding(d.id)>0
          AND NOT EXISTS(SELECT 1 FROM public.finance_documents r WHERE r.organization_id=shop AND r.kind='REVERSAL'
            AND r.reference_id=COALESCE(CASE WHEN d.kind IN ('AGENCY_AP','OPENING_AR','OPENING_AP') THEN d.reference_id END,d.id))))
      ORDER BY d.created_at DESC,d.id DESC LIMIT page_size+1) page;
  ELSIF section='DOCUMENT' THEN
    SELECT * INTO doc FROM public.finance_documents WHERE organization_id=shop AND id=target;
    IF NOT FOUND OR (member_role='CASHIER' AND doc.kind NOT IN ('SALE','RECEIPT','AGENCY','SALE_RETURN','AGENCY_REFUND','EXPENSE','STOCK_USE','CASH_COUNT','DAY_CHECK')) THEN
      RAISE EXCEPTION 'Document is unavailable'; END IF;
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id',l.id,'itemId',l.item_id,'description',l.description,'quantity',l.quantity::TEXT,
      'enteredQuantity',l.entered_quantity::TEXT,'conversionFactor',l.conversion_factor::TEXT,'enteredUnit',l.entered_unit,
      'rateMinor',l.rate_paisa::TEXT,'discountMinor',l.discount_paisa::TEXT,'totalMinor',l.total_paisa::TEXT)||
      CASE WHEN member_role<>'CASHIER' THEN jsonb_build_object('costMinor',l.cost_paisa::TEXT) ELSE '{}'::JSONB END ORDER BY l.position),'[]')
      INTO rows FROM public.finance_document_lines l WHERE l.organization_id=shop AND l.document_id=target;
    RETURN jsonb_build_object('source','CLOUD','asOf',now(),'document',jsonb_build_object('id',doc.id,'number',doc.number,
      'kind',doc.kind,'partyId',doc.party_id,'businessDate',doc.business_date,'dueDate',doc.due_date,'totalMinor',doc.total_paisa::TEXT,
      'details',CASE WHEN member_role<>'CASHIER' THEN doc.details ELSE doc.details-'providerMinor'-'providerId' END),'lines',rows);
  ELSIF section='ASSETS' THEN
    PERFORM private.finance_actor(shop,'FINANCE');
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id',id,'name',name,'acquisitionDate',acquisition_date,'costMinor',cost_paisa::TEXT,
      'depreciationMinor',depreciation_paisa::TEXT,'version',version) ORDER BY id),'[]') INTO rows FROM public.finance_assets WHERE organization_id=shop AND active;
  ELSIF section='PERIODS' THEN
    PERFORM private.finance_actor(shop,'FINANCE');
    SELECT COALESCE(jsonb_agg(jsonb_build_object('month',month_start,'closed',closed) ORDER BY month_start),'[]') INTO rows FROM public.finance_periods WHERE organization_id=shop;
  ELSIF section='RECEIPT' THEN
    SELECT o.receipt INTO result FROM public.finance_operations o WHERE o.organization_id=shop AND o.operation_id=target AND o.actor_id=actor;
    RETURN jsonb_build_object('source','CLOUD','asOf',now(),'receipt',result);
  ELSE RAISE EXCEPTION 'Unknown workspace query'; END IF;
  RETURN jsonb_build_object('source','CLOUD','asOf',now(),'scope','PAGE','hasMore',jsonb_array_length(rows)>page_size,
    'rows',CASE WHEN jsonb_array_length(rows)>page_size THEN rows-(jsonb_array_length(rows)-1) ELSE rows END);
END;
$$;
CREATE FUNCTION public.finance_workspace(p_org UUID,p_section TEXT,p_query JSONB DEFAULT '{}')
RETURNS JSONB LANGUAGE sql STABLE SET search_path='' AS $$ SELECT private.finance_workspace(p_org,p_section,p_query); $$;
REVOKE ALL ON FUNCTION private.finance_workspace(UUID,TEXT,JSONB),public.finance_workspace(UUID,TEXT,JSONB) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.finance_workspace(UUID,TEXT,JSONB),public.finance_workspace(UUID,TEXT,JSONB) TO authenticated;

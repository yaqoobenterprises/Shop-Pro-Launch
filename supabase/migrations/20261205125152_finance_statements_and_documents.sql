-- Stable, complete-or-explicitly-bounded statements. No writes or balance mutations.
CREATE FUNCTION private.finance_statement(shop UUID,mode TEXT,target UUID,since DATE,until DATE)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE label TEXT; events JSONB; opening BIGINT; closing BIGINT; total BIGINT; last_sequence BIGINT; multiplier INTEGER:=CASE WHEN mode='SUPPLIER' THEN -1 ELSE 1 END;
BEGIN
  PERFORM private.finance_actor(shop,CASE WHEN mode='CUSTOMER' THEN 'WRITE' ELSE 'FINANCE' END);
  IF mode NOT IN ('ACCOUNT','CUSTOMER','SUPPLIER') OR target IS NULL OR since IS NULL OR until IS NULL
    OR since>until OR until-since>366 OR until>(now() AT TIME ZONE 'Asia/Karachi')::DATE THEN RAISE EXCEPTION 'Choose a statement range of at most 367 days through today'; END IF;
  IF mode='ACCOUNT' THEN
    SELECT name INTO label FROM public.finance_accounts WHERE organization_id=shop AND id=target AND payment;
  ELSE
    SELECT name INTO label FROM public.finance_parties WHERE organization_id=shop AND id=target AND CASE WHEN mode='CUSTOMER' THEN customer ELSE supplier END;
  END IF;
  IF label IS NULL THEN RAISE EXCEPTION 'Statement selection is unavailable in this shop'; END IF;
  WITH movements AS (
    SELECT j.document_id,sum(l.amount_paisa)::BIGINT*multiplier movement
    FROM public.finance_journal_lines l JOIN public.finance_journals j ON j.id=l.journal_id
      JOIN public.finance_accounts a ON a.id=l.account_id
    WHERE l.organization_id=shop AND CASE WHEN mode='ACCOUNT' THEN l.account_id=target
      ELSE l.party_id=target AND a.code=ANY(CASE WHEN mode='CUSTOMER' THEN ARRAY['1100','2100'] ELSE ARRAY['2000','1300'] END) END
    GROUP BY j.document_id
  ), history AS (
    SELECT d.id,d.number,d.kind,d.business_date,d.sequence_number,d.total_paisa,COALESCE(m.movement,0)::BIGINT movement,
      EXISTS(SELECT 1 FROM public.finance_documents r WHERE r.organization_id=shop AND r.kind='REVERSAL' AND r.reference_id=d.id AND r.business_date<=until) reversed
    FROM public.finance_documents d LEFT JOIN movements m ON m.document_id=d.id
    WHERE d.organization_id=shop AND d.business_date<=until AND (m.document_id IS NOT NULL OR
      (mode<>'ACCOUNT' AND d.party_id=target AND d.kind=ANY(CASE WHEN mode='CUSTOMER'
        THEN ARRAY['SALE','AGENCY','SALE_RETURN','AGENCY_REFUND','RECEIPT','CUSTOMER_REFUND']
        ELSE ARRAY['PURCHASE','ASSET_PURCHASE','PURCHASE_RETURN','PAYMENT','SUPPLIER_REFUND'] END)))
  ), selected AS (
    SELECT *,COALESCE((SELECT sum(movement) FROM history WHERE business_date<since),0)
      +sum(movement) OVER(ORDER BY business_date,sequence_number ROWS UNBOUNDED PRECEDING) running
    FROM history WHERE business_date>=since
  ) SELECT COALESCE((SELECT sum(movement) FROM history WHERE business_date<since),0),
    COALESCE((SELECT sum(movement) FROM history),0),(SELECT count(*) FROM selected),
    COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'number',number,'kind',kind,'businessDate',business_date,
      'totalMinor',total_paisa::TEXT,'movementMinor',movement::TEXT,'balanceMinor',running::TEXT,'reversed',reversed) ORDER BY business_date,sequence_number)
      FROM (SELECT * FROM selected ORDER BY business_date,sequence_number LIMIT 5000) bounded),'[]'),(SELECT COALESCE(max(sequence_number),0) FROM history)
    INTO opening,closing,total,events,last_sequence;
  RETURN jsonb_build_object('source','CLOUD','asOf',now(),'mode',mode,'targetId',target,'name',label,'from',since,'to',until,
    'currency','PKR','lastSequence',last_sequence::TEXT,'openingMinor',opening::TEXT,'closingMinor',closing::TEXT,'complete',total<=5000,'totalRows',total::TEXT,'rows',events);
END;
$$;
CREATE FUNCTION public.finance_statement(p_org UUID,p_mode TEXT,p_target UUID,p_from DATE,p_to DATE)
RETURNS JSONB LANGUAGE sql STABLE SET search_path='' AS $$ SELECT private.finance_statement(p_org,p_mode,p_target,p_from,p_to); $$;
REVOKE ALL ON FUNCTION private.finance_statement(UUID,TEXT,UUID,DATE,DATE),public.finance_statement(UUID,TEXT,UUID,DATE,DATE) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.finance_statement(UUID,TEXT,UUID,DATE,DATE),public.finance_statement(UUID,TEXT,UUID,DATE,DATE) TO authenticated;

CREATE FUNCTION private.finance_document_view(shop UUID,target UUID)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE doc public.finance_documents; member_role TEXT; rows JSONB; movements JSONB; settlements JSONB; party_name TEXT; original_number TEXT;
BEGIN
  PERFORM private.finance_actor(shop,'WRITE'); member_role:=private.get_org_role(shop);
  SELECT * INTO doc FROM public.finance_documents WHERE organization_id=shop AND id=target;
  IF NOT FOUND OR (member_role='CASHIER' AND doc.kind NOT IN ('SALE','RECEIPT','AGENCY','SALE_RETURN','AGENCY_REFUND','EXPENSE','STOCK_USE','CASH_COUNT','DAY_CHECK')) THEN RAISE EXCEPTION 'Document is unavailable'; END IF;
  SELECT p.name INTO party_name FROM public.finance_parties p WHERE p.organization_id=shop AND p.id=doc.party_id;
  SELECT d.number INTO original_number FROM public.finance_documents d WHERE d.organization_id=shop AND d.id=doc.reference_id;
  SELECT COALESCE(jsonb_agg(data ORDER BY position),'[]') INTO rows FROM (
    SELECT l.position,jsonb_build_object('id',l.id,'itemId',l.item_id,'description',l.description,'quantity',l.quantity::TEXT,
      'enteredQuantity',l.entered_quantity::TEXT,'conversionFactor',l.conversion_factor::TEXT,'enteredUnit',l.entered_unit,
      'rateMinor',l.rate_paisa::TEXT,'discountMinor',l.discount_paisa::TEXT,'totalMinor',l.total_paisa::TEXT)||
      CASE WHEN member_role<>'CASHIER' THEN jsonb_build_object('costMinor',l.cost_paisa::TEXT) ELSE '{}'::JSONB END data
    FROM public.finance_document_lines l WHERE l.organization_id=shop AND l.document_id=target
    UNION ALL
    SELECT l.position,jsonb_build_object('id',l.id,'itemId',l.item_id,'description',l.description,'quantity',r.quantity::TEXT,
      'enteredQuantity',r.quantity::TEXT,'enteredUnit',i.unit,'rateMinor','0','discountMinor','0','totalMinor',r.amount_paisa::TEXT)||
      CASE WHEN member_role<>'CASHIER' THEN jsonb_build_object('costMinor',r.cost_paisa::TEXT) ELSE '{}'::JSONB END
    FROM public.finance_return_lines r JOIN public.finance_document_lines l ON l.id=r.source_line_id
      JOIN public.finance_items i ON i.id=l.item_id WHERE r.organization_id=shop AND r.document_id=target
  ) lines;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('accountId',id,'name',name,'amountMinor',amount::TEXT) ORDER BY id),'[]') INTO movements FROM (
    SELECT a.id,a.name,sum(l.amount_paisa)::BIGINT amount FROM public.finance_journal_lines l
      JOIN public.finance_journals j ON j.id=l.journal_id JOIN public.finance_accounts a ON a.id=l.account_id
      WHERE l.organization_id=shop AND j.document_id=target AND a.payment GROUP BY a.id HAVING sum(l.amount_paisa)<>0
  ) payments;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('number',number,'amountMinor',amount_paisa::TEXT) ORDER BY number),'[]') INTO settlements FROM (
    SELECT d.number,a.amount_paisa FROM public.finance_allocations a JOIN public.finance_documents d ON d.id=a.invoice_id
    WHERE a.organization_id=shop AND a.event_id=target AND a.invoice_id<>target ORDER BY d.number LIMIT 1001
  ) allocations;
  RETURN jsonb_build_object('source','CLOUD','asOf',now(),'complete',jsonb_array_length(settlements)<=1000,'partyName',party_name,
    'referenceNumber',original_number,'payments',movements,'allocations',settlements,'outstandingMinor',private.finance_outstanding(target)::TEXT,
    'reversed',EXISTS(SELECT 1 FROM public.finance_documents r WHERE r.organization_id=shop AND r.reference_id=target AND r.kind='REVERSAL'),
    'document',jsonb_build_object('id',doc.id,'number',doc.number,'kind',doc.kind,'partyId',doc.party_id,'businessDate',doc.business_date,
      'dueDate',doc.due_date,'totalMinor',doc.total_paisa::TEXT,'details',CASE WHEN member_role<>'CASHIER' THEN doc.details ELSE doc.details-'providerMinor'-'providerId'-'providerRefundMinor' END),'lines',rows);
END;
$$;
REVOKE ALL ON FUNCTION private.finance_document_view(UUID,UUID) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION private.finance_workspace(shop UUID, section TEXT, query JSONB DEFAULT '{}')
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
    page_size:=100;
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id',a.id,'code',a.code,'name',a.name,'kind',a.kind,'payment',a.payment,'paymentKind',a.payment_kind,'active',a.active,'version',a.version) ORDER BY a.code),'[]')
      INTO rows FROM public.finance_accounts a WHERE a.organization_id=shop AND (member_role<>'CASHIER' OR a.payment);
  ELSIF section='PROVIDERS' THEN
    SELECT COALESCE(jsonb_agg(data ORDER BY id),'[]') INTO rows FROM (
      SELECT p.id,jsonb_build_object('id',p.id,'name',p.name,'customer',false,'supplier',true,'phone','',
        'termsDays',NULL,'active',true,'version',p.version) data FROM public.finance_parties p
      WHERE p.organization_id=shop AND p.supplier AND p.active AND (after_id IS NULL OR p.id>after_id)
        AND p.name ILIKE '%'||needle||'%' ORDER BY p.id LIMIT page_size+1) page;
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
    SELECT COALESCE(jsonb_agg(data ORDER BY sequence_number DESC),'[]') INTO rows FROM (
      SELECT d.id,d.created_at,d.sequence_number,jsonb_build_object('id',d.id,'number',d.number,'kind',d.kind,'businessDate',d.business_date,'dueDate',d.due_date,
        'partyId',d.party_id,'referenceId',d.reference_id,'jobId',d.job_id,'totalMinor',d.total_paisa::TEXT,
        'outstandingMinor',private.finance_outstanding(d.id)::TEXT,'reversed',EXISTS(SELECT 1 FROM public.finance_documents r
          WHERE r.organization_id=shop AND r.kind='REVERSAL' AND r.reference_id=COALESCE(CASE WHEN d.kind IN ('AGENCY_AP','OPENING_AR','OPENING_AP') THEN d.reference_id END,d.id)),
        'createdAt',d.created_at) data FROM public.finance_documents d
      WHERE d.organization_id=shop AND (after_id IS NULL OR d.sequence_number<(SELECT cursor.sequence_number FROM public.finance_documents cursor WHERE cursor.organization_id=shop AND cursor.id=after_id)) AND d.number ILIKE '%'||needle||'%'
        AND (member_role<>'CASHIER' OR d.kind IN ('SALE','RECEIPT','AGENCY','SALE_RETURN','AGENCY_REFUND','EXPENSE','STOCK_USE','CASH_COUNT','DAY_CHECK'))
        AND (query->>'partyId' IS NULL OR d.party_id=(query->>'partyId')::UUID)
        AND (query->>'from' IS NULL OR d.business_date>=(query->>'from')::DATE)
        AND (query->>'to' IS NULL OR d.business_date<=(query->>'to')::DATE)
        AND (section<>'OPEN_INVOICES' OR ((CASE WHEN supplier_filter THEN d.kind IN ('PURCHASE','ASSET_PURCHASE','OPENING_AP','AGENCY_AP')
          ELSE d.kind IN ('SALE','AGENCY','OPENING_AR') END) AND private.finance_outstanding(d.id)>0
          AND NOT EXISTS(SELECT 1 FROM public.finance_documents r WHERE r.organization_id=shop AND r.kind='REVERSAL'
            AND r.reference_id=COALESCE(CASE WHEN d.kind IN ('AGENCY_AP','OPENING_AR','OPENING_AP') THEN d.reference_id END,d.id))))
      ORDER BY d.sequence_number DESC LIMIT page_size+1) page;
  ELSIF section='DOCUMENT' THEN
    RETURN private.finance_document_view(shop,target);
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

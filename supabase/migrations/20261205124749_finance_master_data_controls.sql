-- Versioned, audited payment-account and master-data maintenance. No balance edits.
SET LOCAL lock_timeout='5s';
ALTER TABLE public.finance_accounts ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
CREATE FUNCTION private.finance_save_payment_account(shop UUID,target UUID,record_id UUID,expected_version INTEGER,data JSONB)
RETURNS JSONB LANGUAGE plpgsql SET search_path='' AS $$
DECLARE result JSONB; account public.finance_accounts;
BEGIN
  PERFORM private.finance_actor(shop,'OWNER');
  IF record_id IS NULL THEN
    IF data->>'kind' IS NULL OR data->>'kind' NOT IN ('CASH','BANK','WALLET') THEN RAISE EXCEPTION 'Choose a cash, bank or wallet account'; END IF;
    IF (SELECT count(*) FROM public.finance_accounts WHERE organization_id=shop AND payment)>=50 THEN RAISE EXCEPTION 'This shop already has 50 payment accounts'; END IF;
    INSERT INTO public.finance_accounts(id,organization_id,code,name,kind,payment,payment_kind)
      VALUES(target,shop,'P-'||target::TEXT,btrim(data->>'name'),'ASSET',true,data->>'kind') RETURNING to_jsonb(finance_accounts) INTO result;
  ELSE
    SELECT * INTO account FROM public.finance_accounts WHERE organization_id=shop AND id=target AND payment AND version=expected_version;
    IF NOT FOUND THEN RAISE EXCEPTION 'Account changed or is unavailable; reload before retrying'; END IF;
    IF data->>'kind' IS NOT NULL AND data->>'kind'<>account.payment_kind THEN RAISE EXCEPTION 'Account type cannot change after creation'; END IF;
    IF data->>'active'='false' THEN
      IF COALESCE((SELECT sum(amount_paisa) FROM public.finance_journal_lines WHERE organization_id=shop AND account_id=target),0)<>0 THEN
        RAISE EXCEPTION 'Transfer or correct the remaining balance before archiving this account'; END IF;
      IF account.payment_kind='CASH' AND NOT EXISTS(SELECT 1 FROM public.finance_accounts WHERE organization_id=shop
        AND id<>target AND active AND payment_kind='CASH') THEN RAISE EXCEPTION 'Keep at least one active cash drawer'; END IF;
    END IF;
    UPDATE public.finance_accounts SET name=btrim(data->>'name'),active=COALESCE((data->>'active')::BOOLEAN,true),version=version+1
      WHERE id=target AND organization_id=shop AND version=expected_version RETURNING to_jsonb(finance_accounts) INTO result;
  END IF;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION private.finance_save_payment_account(UUID,UUID,UUID,INTEGER,JSONB) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION private.finance_save_record(shop UUID, record_kind TEXT, record_id UUID, expected_version INTEGER, data JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor UUID; result JSONB; target UUID:=COALESCE(record_id,gen_random_uuid()); changed INTEGER;
  required_role TEXT:=CASE WHEN record_kind='JOB' OR (record_kind='PARTY' AND record_id IS NULL AND data->>'supplier' IS DISTINCT FROM 'true') THEN 'WRITE' ELSE 'FINANCE' END;
BEGIN
  actor:=private.finance_actor(shop,required_role);
  PERFORM 1 FROM public.organizations WHERE id=shop FOR KEY SHARE;
  actor:=private.finance_actor(shop,required_role);
  PERFORM 1 FROM public.finance_settings WHERE organization_id=shop FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Initialize accounting setup first'; END IF;
  IF jsonb_typeof(data) IS DISTINCT FROM 'object' OR octet_length(data::TEXT)>65536 THEN RAISE EXCEPTION 'Record data is too large or invalid'; END IF;
  IF record_kind IN ('PARTY','ITEM','ACCOUNT') AND (data->>'name' IS NULL OR length(btrim(data->>'name')) NOT BETWEEN 1 AND 160) THEN RAISE EXCEPTION 'Name must contain 1 to 160 characters'; END IF;
  IF length(COALESCE(data->>'phone',''))>80 THEN RAISE EXCEPTION 'Phone number is too long'; END IF;
  IF record_id IS NOT NULL AND data->>'active'='false' AND record_kind='ITEM' AND EXISTS(
    SELECT 1 FROM public.finance_items WHERE organization_id=shop AND id=target AND (quantity<>0 OR value_paisa<>0)) THEN
    RAISE EXCEPTION 'Resolve stock on hand before archiving this item'; END IF;
  IF record_id IS NOT NULL AND data->>'active'='false' AND record_kind='PARTY' AND (
    EXISTS(SELECT 1 FROM public.finance_journal_lines l JOIN public.finance_accounts a ON a.id=l.account_id
      WHERE l.organization_id=shop AND l.party_id=target AND a.code IN ('1100','1300','2000','2100','2200')
      GROUP BY a.code HAVING sum(l.amount_paisa)<>0)
    OR EXISTS(SELECT 1 FROM public.finance_jobs WHERE organization_id=shop AND party_id=target AND status IN ('OPEN','READY'))) THEN
    RAISE EXCEPTION 'Resolve this party balance and open jobs before archiving'; END IF;
  IF record_kind='PARTY' THEN
    IF record_id IS NULL THEN
      INSERT INTO public.finance_parties(id,organization_id,name,customer,supplier,phone,terms_days)
      VALUES(target,shop,btrim(data->>'name'),COALESCE((data->>'customer')::BOOLEAN,false),COALESCE((data->>'supplier')::BOOLEAN,false),
        COALESCE(data->>'phone',''),(data->>'termsDays')::INTEGER) RETURNING to_jsonb(finance_parties) INTO result;
    ELSE
      UPDATE public.finance_parties SET name=btrim(data->>'name'),phone=COALESCE(data->>'phone',''),
        terms_days=(data->>'termsDays')::INTEGER,active=COALESCE((data->>'active')::BOOLEAN,true),version=version+1
        WHERE id=target AND organization_id=shop AND version=expected_version RETURNING to_jsonb(finance_parties) INTO result;
    END IF;
  ELSIF record_kind='ITEM' THEN
    IF record_id IS NULL THEN
      INSERT INTO public.finance_items(id,organization_id,name,kind,unit,pack_quantity,price_paisa,low_stock,toner_level)
      VALUES(target,shop,btrim(data->>'name'),data->>'kind',COALESCE(NULLIF(data->>'unit',''),'piece'),
        private.finance_quantity(COALESCE(data->>'packQuantity','1')),private.finance_minor(COALESCE(data->>'priceMinor','0')),
        private.finance_quantity(COALESCE(data->>'lowStock','0'),true),data->>'tonerLevel') RETURNING to_jsonb(finance_items) INTO result;
    ELSE
      UPDATE public.finance_items SET name=btrim(data->>'name'),price_paisa=private.finance_minor(data->>'priceMinor'),
        low_stock=private.finance_quantity(COALESCE(data->>'lowStock','0'),true),toner_level=data->>'tonerLevel',
        last_replaced=(data->>'lastReplaced')::DATE,active=COALESCE((data->>'active')::BOOLEAN,true),version=version+1
        WHERE id=target AND organization_id=shop AND version=expected_version RETURNING to_jsonb(finance_items) INTO result;
    END IF;
  ELSIF record_kind='JOB' THEN
    IF NOT EXISTS(SELECT 1 FROM public.finance_parties WHERE organization_id=shop AND id=(data->>'partyId')::UUID AND customer AND active)
      AND data->>'partyId' IS NOT NULL THEN RAISE EXCEPTION 'Choose an active customer'; END IF;
    IF record_id IS NULL THEN
      INSERT INTO public.finance_jobs(id,organization_id,party_id,title,due_date,notes,created_by)
      VALUES(target,shop,(data->>'partyId')::UUID,btrim(data->>'title'),(data->>'dueDate')::DATE,COALESCE(data->>'notes',''),actor)
      RETURNING to_jsonb(finance_jobs) INTO result;
    ELSE
      IF data->>'status' NOT IN ('OPEN','READY','CANCELLED') THEN RAISE EXCEPTION 'Delivery is recorded by posting the completed sale'; END IF;
      IF data->>'status'='CANCELLED' AND EXISTS(SELECT 1 FROM public.finance_documents source WHERE source.organization_id=shop AND source.job_id=target
        AND source.kind='RECEIPT' AND NOT EXISTS(SELECT 1 FROM public.finance_documents r WHERE r.organization_id=shop AND r.reference_id=source.id AND r.kind='REVERSAL')
        AND (SELECT -COALESCE(sum(l.amount_paisa),0) FROM public.finance_journal_lines l JOIN public.finance_journals j ON j.id=l.journal_id
          JOIN public.finance_accounts a ON a.id=l.account_id WHERE j.document_id=source.id AND a.code='2100')
          >COALESCE((SELECT sum(a.amount_paisa) FROM public.finance_allocations a WHERE a.organization_id=shop AND a.payment_id=source.id AND a.event_id<>source.id),0)) THEN
        RAISE EXCEPTION 'Resolve this job advance before cancelling'; END IF;
      UPDATE public.finance_jobs SET title=btrim(data->>'title'),status=data->>'status',notes=COALESCE(data->>'notes',''),
        due_date=(data->>'dueDate')::DATE,version=version+1 WHERE id=target AND organization_id=shop
        AND version=expected_version AND status IN ('OPEN','READY') RETURNING to_jsonb(finance_jobs) INTO result;
    END IF;
  ELSIF record_kind='ACCOUNT' THEN
    result:=private.finance_save_payment_account(shop,target,record_id,expected_version,data);
  ELSE RAISE EXCEPTION 'Unknown record kind'; END IF;
  IF result IS NULL THEN RAISE EXCEPTION 'Record changed or is unavailable; reload before retrying'; END IF;
  INSERT INTO public.finance_audit(organization_id,actor_id,action,entity_id,details)
    VALUES(shop,actor,'SAVE_'||record_kind,target,data);
  RETURN result;
END;
$$;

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

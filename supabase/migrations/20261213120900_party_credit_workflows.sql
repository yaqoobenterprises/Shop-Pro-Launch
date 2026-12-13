BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.party_allocate(shop UUID,party UUID,payment UUID,document UUID,amount BIGINT) RETURNS VOID
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE credit BIGINT; debt BIGINT; stock_linked boolean;
BEGIN
  SELECT remaining_minor INTO credit FROM private.party_payment_balances WHERE organization_id=shop AND party_id=party AND id=payment AND voided_at IS NULL;
  SELECT d.remaining_minor,d.stock_linked INTO debt,stock_linked FROM private.party_document_balances d WHERE organization_id=shop AND party_id=party AND id=document AND voided_at IS NULL;
  IF credit IS NULL OR debt IS NULL OR amount<=0 OR amount>credit OR amount>debt THEN RAISE EXCEPTION 'Allocation exceeds the available advance or unpaid document'; END IF;
  INSERT INTO public.party_allocations(organization_id,party_id,payment_id,document_id,inventory_document_id,amount_minor,created_by)
    VALUES(shop,party,payment,CASE WHEN NOT stock_linked THEN document END,
      CASE WHEN stock_linked THEN document END,amount,auth.uid());
END $$;
CREATE FUNCTION private.party_write(shop UUID,op UUID,action TEXT,data JSONB) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c public.inventory_parties; d public.party_documents; p public.party_payments; saved public.party_operations;
  intent JSONB:=jsonb_build_object('action',action,'data',data); result JSONB; amount BIGINT; paid BIGINT; remaining BIGINT;
  day DATE; due DATE; reason TEXT; party UUID; target_date DATE;
BEGIN
  PERFORM private.lock_inventory(shop);
  IF op IS NULL OR action IS NULL OR action NOT IN ('CREATE','EDIT','ARCHIVE','RESTORE','DOCUMENT','PAYMENT','ALLOCATE','UNALLOCATE','VOID_DOCUMENT','VOID_PAYMENT')
    OR data IS NULL OR jsonb_typeof(data)<>'object' THEN RAISE EXCEPTION 'Invalid customer or supplier operation'; END IF;
  SELECT * INTO saved FROM public.party_operations WHERE organization_id=shop AND operation=op;
  IF FOUND THEN
    IF saved.actor<>auth.uid() OR saved.intent<>intent THEN RAISE EXCEPTION 'Operation already used with different details'; END IF;
    RETURN saved.result;
  END IF;
  IF action='CREATE' THEN
    IF coalesce(data->>'kind','') NOT IN ('CUSTOMER','SUPPLIER') THEN RAISE EXCEPTION 'Choose customer or supplier'; END IF;
    INSERT INTO public.inventory_parties(id,organization_id,kind,name,phone,notes)
      VALUES(gen_random_uuid(),shop,CASE data->>'kind' WHEN 'CUSTOMER' THEN 'customer' ELSE 'vendor' END,
        btrim(data->>'name'),btrim(COALESCE(data->>'phone','')),COALESCE(data->>'notes','')) RETURNING * INTO c;
    IF COALESCE(data->>'openingMinor','0')<>'0' THEN
      amount:=private.party_amount(data->>'openingMinor'); day:=private.party_date(shop,data->>'date');
      IF data->>'openingDirection'='DUE' THEN
        INSERT INTO public.party_documents(organization_id,party_id,kind,amount_minor,business_date,reference,created_by)
          VALUES(shop,c.id,'OPENING',amount,day,'Opening balance',auth.uid());
      ELSIF data->>'openingDirection'='ADVANCE' THEN
        INSERT INTO public.party_payments(organization_id,party_id,opening,amount_minor,business_date,reference,created_by)
          VALUES(shop,c.id,true,amount,day,'Opening advance',auth.uid());
      ELSE RAISE EXCEPTION 'Choose an opening balance direction'; END IF;
    END IF;
  ELSE
    party:=COALESCE(data->>'partyId',data->>'id')::UUID;
    SELECT * INTO c FROM public.inventory_parties WHERE organization_id=shop AND id=party FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Customer or supplier not found'; END IF;
    IF NOT c.active AND action<>'RESTORE' THEN RAISE EXCEPTION 'Restore this customer or supplier first'; END IF;
    IF action IN ('EDIT','ARCHIVE','RESTORE') AND (data->>'version')::INTEGER IS DISTINCT FROM c.version THEN
      RAISE EXCEPTION 'This contact changed. Refresh before saving';
    END IF;
    IF action='EDIT' THEN
      IF data ? 'kind' AND data->>'kind' IS DISTINCT FROM (CASE c.kind WHEN 'customer' THEN 'CUSTOMER' ELSE 'SUPPLIER' END) THEN RAISE EXCEPTION 'Customer or supplier type cannot change'; END IF;
      UPDATE public.inventory_parties SET name=btrim(data->>'name'),phone=btrim(COALESCE(data->>'phone','')),notes=COALESCE(data->>'notes',''),
        version=version+1 WHERE organization_id=shop AND id=c.id RETURNING * INTO c;
    ELSIF action IN ('ARCHIVE','RESTORE') THEN
      result:=private.party_contact_json(c);
      IF action='ARCHIVE' AND (result->>'dueMinor'<>'0' OR result->>'advanceMinor'<>'0') THEN RAISE EXCEPTION 'Clear unpaid documents and advances before archiving'; END IF;
      UPDATE public.inventory_parties SET active=(action='RESTORE'),version=version+1 WHERE organization_id=shop AND id=c.id RETURNING * INTO c;
    ELSIF action='DOCUMENT' THEN
      amount:=private.party_amount(data->>'amountMinor'); day:=private.party_date(shop,data->>'date');
      due:=NULLIF(data->>'dueDate','')::DATE;
      IF due IS NOT NULL AND ((data->>'dueDate') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR due<day) THEN RAISE EXCEPTION 'Due date must be on or after the document date'; END IF;
      paid:=CASE WHEN COALESCE(data->>'paidMinor','0')='0' THEN 0 ELSE private.party_amount(data->>'paidMinor') END;
      IF paid>amount THEN RAISE EXCEPTION 'Amount paid cannot exceed this document total; record an advance separately'; END IF;
      INSERT INTO public.party_documents(organization_id,party_id,kind,amount_minor,business_date,due_date,reference,note,created_by)
        VALUES(shop,c.id,CASE WHEN c.kind='customer' THEN 'SALE' ELSE 'BILL' END,amount,day,due,btrim(COALESCE(data->>'reference','')),COALESCE(data->>'note',''),auth.uid()) RETURNING * INTO d;
      IF paid>0 THEN
        INSERT INTO public.party_payments(organization_id,party_id,amount_minor,account_id,business_date,reference,note,created_by)
          VALUES(shop,c.id,paid,(data->>'accountId')::UUID,day,d.reference,d.note,auth.uid()) RETURNING * INTO p;
        PERFORM private.party_cash(p,c.kind);
        PERFORM private.party_allocate(shop,c.id,p.id,d.id,paid);
      END IF;
    ELSIF action='PAYMENT' THEN
      amount:=private.party_amount(data->>'amountMinor'); day:=private.party_date(shop,data->>'date');
      INSERT INTO public.party_payments(organization_id,party_id,amount_minor,account_id,business_date,reference,note,created_by)
        VALUES(shop,c.id,amount,(data->>'accountId')::UUID,day,btrim(COALESCE(data->>'reference','')),COALESCE(data->>'note',''),auth.uid()) RETURNING * INTO p;
      PERFORM private.party_cash(p,c.kind);
      IF NULLIF(data->>'documentId','') IS NOT NULL THEN
        SELECT remaining_minor,business_date INTO remaining,target_date FROM private.party_document_balances WHERE organization_id=shop AND party_id=c.id AND id=(data->>'documentId')::UUID AND voided_at IS NULL;
        IF remaining IS NULL OR remaining<=0 THEN RAISE EXCEPTION 'Select an unpaid document'; END IF;
        IF day < target_date THEN RAISE EXCEPTION 'Payment date cannot precede the document date. Record an earlier payment as an advance'; END IF;
        PERFORM private.party_allocate(shop,c.id,p.id,(data->>'documentId')::UUID,least(remaining,amount));
      END IF;
    ELSIF action='ALLOCATE' THEN
      PERFORM private.party_allocate(shop,c.id,(data->>'paymentId')::UUID,(data->>'documentId')::UUID,private.party_amount(data->>'amountMinor'));
    ELSE
      reason:=btrim(COALESCE(data->>'reason',''));
      IF length(reason) NOT BETWEEN 3 AND 500 THEN RAISE EXCEPTION 'Enter a cancellation reason of 3 to 500 characters'; END IF;
      IF action='UNALLOCATE' THEN
        UPDATE public.party_allocations SET voided_at=now(),void_reason=reason,voided_by=auth.uid()
          WHERE organization_id=shop AND party_id=c.id AND (document_id=(data->>'id')::UUID OR inventory_document_id=(data->>'id')::UUID) AND voided_at IS NULL
            AND EXISTS (SELECT 1 FROM public.party_payments receipt WHERE receipt.organization_id=shop AND receipt.id=party_allocations.payment_id AND receipt.voided_at IS NULL);
        IF NOT FOUND THEN RAISE EXCEPTION 'No applied payments found for this document'; END IF;
      ELSIF action='VOID_DOCUMENT' THEN
        SELECT * INTO d FROM public.party_documents WHERE organization_id=shop AND party_id=c.id AND id=(data->>'id')::UUID AND voided_at IS NULL;
        IF NOT FOUND THEN RAISE EXCEPTION 'Active document not found'; END IF;
        IF EXISTS(SELECT 1 FROM public.party_allocations a JOIN public.party_payments receipt ON receipt.organization_id=a.organization_id AND receipt.id=a.payment_id
          WHERE a.organization_id=shop AND a.document_id=d.id AND a.voided_at IS NULL AND receipt.voided_at IS NULL) THEN RAISE EXCEPTION 'Unapply allocated payments before cancelling this document'; END IF;
        UPDATE public.party_documents SET voided_at=now(),void_reason=reason,voided_by=auth.uid() WHERE organization_id=shop AND id=d.id;
      ELSE
        SELECT * INTO p FROM public.party_payments WHERE organization_id=shop AND party_id=c.id AND id=(data->>'id')::UUID AND voided_at IS NULL;
        IF NOT FOUND THEN RAISE EXCEPTION 'Active payment not found'; END IF;
        PERFORM private.party_cash(p,c.kind,true);
        UPDATE public.party_payments SET voided_at=now(),void_reason=reason,voided_by=auth.uid() WHERE organization_id=shop AND id=p.id;
      END IF;
    END IF;
  END IF;
  result:=private.party_contact_json(c);
  INSERT INTO public.party_operations(organization_id,operation,actor,intent,result) VALUES(shop,op,auth.uid(),intent,result);
  RETURN result;
END $$;
CREATE FUNCTION public.party_write(p_org UUID,p_operation UUID,p_action TEXT,p_data JSONB) RETURNS JSONB
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT private.party_write(p_org,p_operation,p_action,p_data); $$;
REVOKE ALL ON FUNCTION private.party_allocate(UUID,UUID,UUID,UUID,BIGINT),private.party_write(UUID,UUID,TEXT,JSONB),
  public.party_write(UUID,UUID,TEXT,JSONB) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.party_write(UUID,UUID,TEXT,JSONB),public.party_write(UUID,UUID,TEXT,JSONB) TO authenticated;

CREATE FUNCTION private.party_read(shop UUID,query JSONB) RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE c public.inventory_parties; rows JSONB; documents JSONB; payments JSONB; summary JSONB; more BOOLEAN;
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
  IF coalesce((query->>'obligations')::boolean,false) THEN
    SELECT jsonb_build_object(
      'receivables',jsonb_build_object('amount',coalesce(sum(remaining_minor) FILTER(WHERE contact.kind='customer'),0)::text,
        'count',count(*) FILTER(WHERE contact.kind='customer')),
      'payables',jsonb_build_object('amount',coalesce(sum(remaining_minor) FILTER(WHERE contact.kind='vendor'),0)::text,
        'count',count(*) FILTER(WHERE contact.kind='vendor'))) INTO summary
    FROM private.party_document_balances d
    JOIN public.inventory_parties contact ON contact.organization_id=d.organization_id AND contact.id=d.party_id
    WHERE d.organization_id=shop AND d.voided_at IS NULL AND d.remaining_minor>0;
    RETURN summary;
  END IF;
  IF query ? 'partyId' THEN
    SELECT * INTO c FROM public.inventory_parties WHERE organization_id=shop AND id=(query->>'partyId')::UUID;
    IF NOT FOUND THEN RAISE EXCEPTION 'Customer or supplier not found'; END IF;
    SELECT COALESCE(jsonb_agg(row ORDER BY created_at DESC,id DESC) FILTER(WHERE position<=50),'[]'),count(*)>50 INTO documents,documents_more FROM (
      SELECT d.id,d.created_at,row_number() OVER(ORDER BY d.created_at DESC,d.id DESC) position,
        jsonb_build_object('id',d.id,'kind',d.kind,'amountMinor',d.amount_minor::TEXT,'remainingMinor',d.remaining_minor::TEXT,
          'date',d.business_date,'dueDate',d.due_date,'reference',d.reference,'note',d.note,'createdAt',d.created_at,
          'voidedAt',d.voided_at,'voidReason',d.void_reason,'stockLinked',d.stock_linked,'stockAppliedMinor',d.stock_applied_minor::text) row
      FROM private.party_document_balances d WHERE organization_id=shop AND party_id=c.id
        AND (query->'documentsAfter' IS NULL OR (d.created_at,d.id)<((query->'documentsAfter'->>'at')::TIMESTAMPTZ,(query->'documentsAfter'->>'id')::UUID))
      ORDER BY d.created_at DESC,d.id DESC LIMIT 51
    ) bounded;
    SELECT COALESCE(jsonb_agg(row ORDER BY created_at DESC,id DESC) FILTER(WHERE position<=50),'[]'),count(*)>50 INTO payments,payments_more FROM (
      SELECT p.id,p.created_at,row_number() OVER(ORDER BY p.created_at DESC,p.id DESC) position,
        jsonb_build_object('id',p.id,'amountMinor',p.amount_minor::TEXT,'remainingMinor',p.remaining_minor::TEXT,'opening',p.opening,
          'date',p.business_date,'reference',p.reference,'note',p.note,'accountName',a.name,'accountId',p.account_id,
          'createdAt',p.created_at,'voidedAt',p.voided_at,'voidReason',p.void_reason,'stockDocumentId',p.stock_document_id) row
      FROM (
        SELECT p.id,p.organization_id,p.party_id,p.amount_minor,p.remaining_minor,p.opening,p.business_date,
          p.reference,p.note,p.account_id,p.created_at,p.voided_at,p.void_reason,NULL::uuid AS stock_document_id
        FROM private.party_payment_balances p WHERE p.organization_id=shop AND p.party_id=c.id
        UNION ALL
        SELECT p.id,p.organization_id,d.party_id,p.amount_paisa,0::bigint,false,p.business_date,
          coalesce(d.reference,'#'||d.document_number::text),'',p.account_id,p.created_at,
          rev.created_at,rev.reversal_reason,d.id
        FROM public.inventory_payments p
        JOIN public.inventory_documents d ON d.organization_id=p.organization_id AND d.id=p.document_id
        LEFT JOIN public.inventory_payments rev ON rev.organization_id=p.organization_id AND rev.reverses_payment_id=p.id
        WHERE p.organization_id=shop AND d.party_id=c.id AND p.reverses_payment_id IS NULL
      ) p LEFT JOIN public.payment_accounts a ON a.organization_id=p.organization_id AND a.id=p.account_id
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
    SELECT id,lower(name) sort_name,private.party_contact_json(p) row FROM public.inventory_parties p
      WHERE organization_id=shop AND p.kind=CASE party_kind WHEN 'CUSTOMER' THEN 'customer' ELSE 'vendor' END AND active=(state='active')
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
    FROM (SELECT private.party_contact_json(p) value FROM public.inventory_parties p WHERE organization_id=shop AND p.kind=CASE party_kind WHEN 'CUSTOMER' THEN 'customer' ELSE 'vendor' END AND active) all_active;
  IF more THEN cursor:=jsonb_build_object('name',lower(rows->99->>'name'),'id',rows->99->>'id'); END IF;
  RETURN jsonb_build_object('rows',rows,'hasMore',more,'cursor',cursor,'summary',summary,'asOf',now());
END $$;
CREATE FUNCTION public.party_read(p_org UUID,p_query JSONB DEFAULT '{}') RETURNS JSONB
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$ SELECT private.party_read(p_org,p_query); $$;
REVOKE ALL ON FUNCTION private.party_read(UUID,JSONB),public.party_read(UUID,JSONB) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.party_read(UUID,JSONB),public.party_read(UUID,JSONB) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;

SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
CREATE FUNCTION private.party_allocate(shop UUID,party UUID,payment UUID,document UUID,amount BIGINT) RETURNS VOID
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE credit BIGINT; debt BIGINT;
BEGIN
  SELECT remaining_minor INTO credit FROM private.party_payment_balances WHERE organization_id=shop AND party_id=party AND id=payment AND voided_at IS NULL;
  SELECT remaining_minor INTO debt FROM private.party_document_balances WHERE organization_id=shop AND party_id=party AND id=document AND voided_at IS NULL;
  IF credit IS NULL OR debt IS NULL OR amount<=0 OR amount>credit OR amount>debt THEN RAISE EXCEPTION 'Allocation exceeds the available advance or unpaid document'; END IF;
  INSERT INTO public.party_allocations(organization_id,party_id,payment_id,document_id,amount_minor,created_by)
    VALUES(shop,party,payment,document,amount,auth.uid());
END $$;
CREATE FUNCTION private.party_write(shop UUID,op UUID,action TEXT,data JSONB) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c public.party_contacts; d public.party_documents; p public.party_payments; saved public.party_operations;
  intent JSONB:=jsonb_build_object('action',action,'data',data); result JSONB; amount BIGINT; paid BIGINT; remaining BIGINT;
  day DATE; due DATE; reason TEXT; party UUID;
BEGIN
  IF private.party_role(shop) IS NULL THEN RAISE EXCEPTION 'Active owner or manager access required'; END IF;
  IF op IS NULL OR action IS NULL OR action NOT IN ('CREATE','EDIT','ARCHIVE','RESTORE','DOCUMENT','PAYMENT','ALLOCATE','UNALLOCATE','VOID_DOCUMENT','VOID_PAYMENT')
    OR data IS NULL OR jsonb_typeof(data)<>'object' THEN RAISE EXCEPTION 'Invalid customer or supplier operation'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(shop::TEXT||op::TEXT,0));
  SELECT * INTO saved FROM public.party_operations WHERE organization_id=shop AND operation=op;
  IF FOUND THEN
    IF saved.actor<>auth.uid() OR saved.intent<>intent THEN RAISE EXCEPTION 'Operation already used with different details'; END IF;
    RETURN saved.result;
  END IF;
  IF action='CREATE' THEN
    INSERT INTO public.party_contacts(organization_id,kind,name,phone,notes)
      VALUES(shop,data->>'kind',btrim(data->>'name'),btrim(COALESCE(data->>'phone','')),COALESCE(data->>'notes','')) RETURNING * INTO c;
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
    SELECT * INTO c FROM public.party_contacts WHERE organization_id=shop AND id=party FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Customer or supplier not found'; END IF;
    IF NOT c.active AND action<>'RESTORE' THEN RAISE EXCEPTION 'Restore this customer or supplier first'; END IF;
    IF action IN ('EDIT','ARCHIVE','RESTORE') AND (data->>'version')::INTEGER IS DISTINCT FROM c.version THEN
      RAISE EXCEPTION 'This contact changed. Refresh before saving';
    END IF;
    IF action='EDIT' THEN
      IF data ? 'kind' AND data->>'kind' IS DISTINCT FROM c.kind THEN RAISE EXCEPTION 'Customer or supplier type cannot change'; END IF;
      UPDATE public.party_contacts SET name=btrim(data->>'name'),phone=btrim(COALESCE(data->>'phone','')),notes=COALESCE(data->>'notes',''),
        version=version+1,updated_at=now() WHERE organization_id=shop AND id=c.id RETURNING * INTO c;
    ELSIF action IN ('ARCHIVE','RESTORE') THEN
      result:=private.party_contact_json(c);
      IF action='ARCHIVE' AND (result->>'dueMinor'<>'0' OR result->>'advanceMinor'<>'0') THEN RAISE EXCEPTION 'Clear unpaid documents and advances before archiving'; END IF;
      UPDATE public.party_contacts SET active=(action='RESTORE'),version=version+1,updated_at=now() WHERE organization_id=shop AND id=c.id RETURNING * INTO c;
    ELSIF action='DOCUMENT' THEN
      amount:=private.party_amount(data->>'amountMinor'); day:=private.party_date(shop,data->>'date');
      due:=NULLIF(data->>'dueDate','')::DATE;
      IF due IS NOT NULL AND ((data->>'dueDate') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR due<day) THEN RAISE EXCEPTION 'Due date must be on or after the document date'; END IF;
      paid:=CASE WHEN COALESCE(data->>'paidMinor','0')='0' THEN 0 ELSE private.party_amount(data->>'paidMinor') END;
      IF paid>amount THEN RAISE EXCEPTION 'Amount paid cannot exceed this document total; record an advance separately'; END IF;
      INSERT INTO public.party_documents(organization_id,party_id,kind,amount_minor,business_date,due_date,reference,note,created_by)
        VALUES(shop,c.id,CASE WHEN c.kind='CUSTOMER' THEN 'SALE' ELSE 'BILL' END,amount,day,due,btrim(COALESCE(data->>'reference','')),COALESCE(data->>'note',''),auth.uid()) RETURNING * INTO d;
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
        SELECT remaining_minor INTO remaining FROM private.party_document_balances WHERE organization_id=shop AND party_id=c.id AND id=(data->>'documentId')::UUID AND voided_at IS NULL;
        IF remaining IS NULL OR remaining<=0 THEN RAISE EXCEPTION 'Select an unpaid document'; END IF;
        PERFORM private.party_allocate(shop,c.id,p.id,(data->>'documentId')::UUID,least(remaining,amount));
      END IF;
    ELSIF action='ALLOCATE' THEN
      PERFORM private.party_allocate(shop,c.id,(data->>'paymentId')::UUID,(data->>'documentId')::UUID,private.party_amount(data->>'amountMinor'));
    ELSE
      reason:=btrim(COALESCE(data->>'reason',''));
      IF length(reason) NOT BETWEEN 3 AND 500 THEN RAISE EXCEPTION 'Enter a cancellation reason of 3 to 500 characters'; END IF;
      IF action='UNALLOCATE' THEN
        UPDATE public.party_allocations SET voided_at=now(),void_reason=reason,voided_by=auth.uid()
          WHERE organization_id=shop AND party_id=c.id AND document_id=(data->>'id')::UUID AND voided_at IS NULL;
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

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- Only new credit-workspace sales enter active income reports. Historical books
-- retain their original classification, balances, source IDs and posting paths.
ALTER TABLE public.party_documents ADD COLUMN credit_workspace boolean NOT NULL DEFAULT false;
ALTER TABLE public.party_payments ADD COLUMN credit_workspace boolean NOT NULL DEFAULT false;
CREATE INDEX customer_credit_sales_activity ON public.party_documents(organization_id,business_date,created_at,id)
  WHERE credit_workspace AND kind='SALE';
CREATE INDEX customer_credit_payment_activity ON public.party_payments(organization_id,business_date,created_at,id)
  WHERE credit_workspace AND NOT opening;

CREATE FUNCTION private.customer_credit_fifo(shop uuid, customer uuid) RETURNS void
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE debt record; receipt record; remaining bigint; available bigint; applied bigint;
BEGIN
  FOR debt IN SELECT * FROM private.party_document_balances
    WHERE organization_id=shop AND party_id=customer AND voided_at IS NULL AND remaining_minor>0
    ORDER BY business_date,created_at,id
  LOOP
    remaining:=debt.remaining_minor;
    FOR receipt IN SELECT * FROM private.party_payment_balances
      WHERE organization_id=shop AND party_id=customer AND voided_at IS NULL AND remaining_minor>0
      ORDER BY business_date,created_at,id
    LOOP
      SELECT remaining_minor INTO available FROM private.party_payment_balances
        WHERE organization_id=shop AND id=receipt.id;
      applied:=least(remaining,available);
      IF applied>0 THEN
        PERFORM private.party_allocate(shop,customer,receipt.id,debt.id,applied);
        -- A backdated receipt can be an advance; applying it must never predate
        -- either source document. Existing allocations outside this transaction stay unchanged.
        UPDATE private.shop_party_event_dates event SET business_date=greatest(event.business_date,debt.business_date,receipt.business_date)
          FROM public.party_allocations allocation WHERE event.organization_id=shop AND event.event='allocate'
            AND event.source_id=allocation.id AND allocation.organization_id=shop AND allocation.payment_id=receipt.id
            AND coalesce(allocation.document_id,allocation.inventory_document_id)=debt.id AND allocation.created_at=transaction_timestamp();
        remaining:=remaining-applied;
      END IF;
      EXIT WHEN remaining=0;
    END LOOP;
  END LOOP;
END $$;

CREATE FUNCTION public.customer_credit_write(p_operation uuid,p_action text,p_data jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE shop uuid:=private.selected_cashbook_shop(); actor uuid:=auth.uid();
  contact public.inventory_parties; document public.party_documents; payment public.party_payments;
  saved public.party_operations; intent jsonb:=jsonb_build_object('workspace','customer_credit','action',p_action,'data',p_data);
  answer jsonb; amount bigint; paid bigint; opening bigint; day date; due date; reason text;
BEGIN
  IF shop IS NULL THEN RAISE EXCEPTION 'An active verified shop is required' USING ERRCODE='42501'; END IF;
  PERFORM private.lock_inventory(shop);
  IF p_operation IS NULL OR p_action IS NULL OR p_action NOT IN
    ('CREATE','EDIT','ARCHIVE','RESTORE','SALE','RECEIVE','VOID_DOCUMENT','VOID_PAYMENT')
    OR p_data IS NULL OR jsonb_typeof(p_data)<>'object' THEN
    RAISE EXCEPTION 'Invalid customer credit operation' USING ERRCODE='22023';
  END IF;
  SELECT * INTO saved FROM public.party_operations WHERE organization_id=shop AND operation=p_operation;
  IF FOUND THEN
    IF saved.actor IS DISTINCT FROM actor OR saved.intent IS DISTINCT FROM intent THEN
      RAISE EXCEPTION 'This posting reference was already used with different details' USING ERRCODE='22023';
    END IF;
    RETURN saved.result;
  END IF;
  IF p_action IN ('CREATE','EDIT') AND
    (coalesce(length(btrim(p_data->>'name')),0) NOT BETWEEN 1 AND 100
      OR length(coalesce(p_data->>'phone',''))>40 OR length(coalesce(p_data->>'notes',''))>500) THEN
    RAISE EXCEPTION 'Enter a customer name of 1 to 100 characters, phone up to 40 and notes up to 500';
  END IF;
  IF p_action='CREATE' THEN
    INSERT INTO public.inventory_parties(id,organization_id,kind,name,phone,notes)
      VALUES(gen_random_uuid(),shop,'customer',btrim(p_data->>'name'),btrim(coalesce(p_data->>'phone','')),coalesce(p_data->>'notes',''))
      RETURNING * INTO contact;
    opening:=CASE WHEN coalesce(p_data->>'openingMinor','0')='0' THEN 0 ELSE private.party_amount(p_data->>'openingMinor') END;
    IF opening>0 THEN
      day:=private.party_date(shop,p_data->>'date');
      IF p_data->>'openingDirection'='DUE' THEN
        INSERT INTO public.party_documents(organization_id,party_id,kind,amount_minor,business_date,reference,created_by,credit_workspace)
          VALUES(shop,contact.id,'OPENING',opening,day,'Opening balance',actor,true) RETURNING * INTO document;
      ELSIF p_data->>'openingDirection'='ADVANCE' THEN
        INSERT INTO public.party_payments(organization_id,party_id,opening,amount_minor,business_date,reference,created_by,credit_workspace)
          VALUES(shop,contact.id,true,opening,day,'Opening advance',actor,true) RETURNING * INTO payment;
      ELSE RAISE EXCEPTION 'Choose opening balance or opening advance'; END IF;
    END IF;
  ELSE
    SELECT * INTO contact FROM public.inventory_parties
      WHERE organization_id=shop AND id=(p_data->>'customerId')::uuid AND kind='customer' FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Customer not found'; END IF;
    IF NOT contact.active AND p_action<>'RESTORE' THEN RAISE EXCEPTION 'Restore this customer before recording activity'; END IF;
    IF p_action IN ('EDIT','ARCHIVE','RESTORE') AND (p_data->>'version')::integer IS DISTINCT FROM contact.version THEN
      RAISE EXCEPTION 'This customer changed. Refresh before saving' USING ERRCODE='PT409';
    END IF;
    IF p_action='EDIT' THEN
      UPDATE public.inventory_parties SET name=btrim(p_data->>'name'),phone=btrim(coalesce(p_data->>'phone','')),
        notes=coalesce(p_data->>'notes',''),version=version+1 WHERE id=contact.id RETURNING * INTO contact;
    ELSIF p_action IN ('ARCHIVE','RESTORE') THEN
      answer:=private.party_contact_json(contact);
      IF p_action='ARCHIVE' AND (answer->>'dueMinor'<>'0' OR answer->>'advanceMinor'<>'0') THEN
        RAISE EXCEPTION 'Clear the outstanding balance and advance before archiving';
      END IF;
      UPDATE public.inventory_parties SET active=(p_action='RESTORE'),version=version+1
        WHERE id=contact.id RETURNING * INTO contact;
    ELSIF p_action IN ('SALE','RECEIVE') THEN
      amount:=private.party_amount(p_data->>'amountMinor'); day:=private.party_date(shop,p_data->>'date');
      paid:=CASE WHEN p_action='RECEIVE' THEN amount WHEN coalesce(p_data->>'paidMinor','0')='0' THEN 0
        ELSE private.party_amount(p_data->>'paidMinor') END;
      -- Cashbook posting locks the account before its read revision. Keep the
      -- same order before inserting credit documents that also bump that revision.
      IF paid>0 THEN
        PERFORM 1 FROM public.payment_accounts WHERE organization_id=shop AND id=(p_data->>'accountId')::uuid AND is_active FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Choose an active receiving account in this shop'; END IF;
      END IF;
      IF length(coalesce(p_data->>'reference',''))>100 OR length(coalesce(p_data->>'note',''))>500 THEN
        RAISE EXCEPTION 'Reference must be at most 100 characters and notes at most 500';
      END IF;
      IF p_action='SALE' THEN
        due:=nullif(p_data->>'dueDate','')::date;
        IF due IS NOT NULL AND (p_data->>'dueDate' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR due<day) THEN
          RAISE EXCEPTION 'Due date must be on or after the sale date';
        END IF;
        IF paid>amount THEN RAISE EXCEPTION 'Received now cannot exceed the sale total. Record extra money with Receive payment'; END IF;
        INSERT INTO public.party_documents(organization_id,party_id,kind,amount_minor,business_date,due_date,reference,note,created_by,credit_workspace)
          VALUES(shop,contact.id,'SALE',amount,day,due,btrim(coalesce(p_data->>'reference','')),coalesce(p_data->>'note',''),actor,true)
          RETURNING * INTO document;
      END IF;
      IF paid>0 THEN
        IF nullif(p_data->>'accountId','') IS NULL THEN RAISE EXCEPTION 'Choose the account receiving this payment'; END IF;
        INSERT INTO public.party_payments(organization_id,party_id,amount_minor,account_id,business_date,reference,note,created_by,credit_workspace)
          VALUES(shop,contact.id,paid,(p_data->>'accountId')::uuid,day,btrim(coalesce(p_data->>'reference','')),
            coalesce(p_data->>'note',''),actor,true) RETURNING * INTO payment;
        -- This is the sole cash posting. No income transaction is inserted.
        PERFORM private.party_cash(payment,'customer');
      END IF;
      PERFORM private.customer_credit_fifo(shop,contact.id);
    ELSE
      reason:=btrim(coalesce(p_data->>'reason',''));
      IF length(reason) NOT BETWEEN 3 AND 500 THEN RAISE EXCEPTION 'Enter a cancellation reason of 3 to 500 characters'; END IF;
      IF p_action='VOID_DOCUMENT' THEN
        SELECT * INTO document FROM public.party_documents WHERE organization_id=shop AND party_id=contact.id
          AND id=(p_data->>'entryId')::uuid AND credit_workspace AND voided_at IS NULL FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Active customer credit entry not found'; END IF;
        UPDATE public.party_allocations SET voided_at=now(),void_reason=reason,voided_by=actor
          WHERE organization_id=shop AND party_id=contact.id AND document_id=document.id AND voided_at IS NULL;
        UPDATE public.party_documents SET voided_at=now(),void_reason=reason,voided_by=actor WHERE id=document.id;
      ELSE
        SELECT * INTO payment FROM public.party_payments WHERE organization_id=shop AND party_id=contact.id
          AND id=(p_data->>'entryId')::uuid AND credit_workspace AND voided_at IS NULL FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Active customer payment not found'; END IF;
        PERFORM private.party_cash(payment,'customer',true);
        UPDATE public.party_payments SET voided_at=now(),void_reason=reason,voided_by=actor WHERE id=payment.id;
      END IF;
      -- Freed credit is reapplied to the oldest remaining debt. It never posts cash again.
      PERFORM private.customer_credit_fifo(shop,contact.id);
    END IF;
  END IF;
  answer:=jsonb_build_object('organizationId',shop,'customer',private.party_contact_json(contact),
    'documentId',document.id,'paymentId',payment.id,'operation',p_operation);
  INSERT INTO public.party_operations(organization_id,operation,actor,intent,result)
    VALUES(shop,p_operation,actor,intent,answer);
  RETURN answer;
END $$;
REVOKE ALL ON FUNCTION private.customer_credit_fifo(uuid,uuid),public.customer_credit_write(uuid,text,jsonb)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.customer_credit_write(uuid,text,jsonb) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;

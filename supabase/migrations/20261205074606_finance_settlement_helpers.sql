CREATE FUNCTION private.finance_minor(value TEXT, signed BOOLEAN DEFAULT FALSE)
RETURNS BIGINT LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
BEGIN
  IF value IS NULL OR value !~ '^-?(0|[1-9][0-9]*)$' OR (NOT signed AND left(value,1)='-') THEN
    RAISE EXCEPTION 'Enter exact integer minor units'; END IF;
  RETURN value::BIGINT;
END;
$$;
CREATE FUNCTION private.finance_quantity(value TEXT, allow_zero BOOLEAN DEFAULT FALSE)
RETURNS NUMERIC LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE quantity NUMERIC;
BEGIN
  IF value IS NULL OR value !~ '^(0|[1-9][0-9]*)(\.[0-9]{1,6})?$' THEN RAISE EXCEPTION 'Invalid item quantity'; END IF;
  quantity:=value::NUMERIC;
  IF quantity<0 OR (quantity=0 AND NOT allow_zero) OR quantity>=100000000000000 THEN RAISE EXCEPTION 'Quantity outside supported range'; END IF;
  RETURN quantity;
END;
$$;
CREATE FUNCTION private.finance_payments(document UUID, payments JSONB, direction INTEGER)
RETURNS BIGINT LANGUAGE plpgsql SET search_path='' AS $$
DECLARE entry JSONB; amount BIGINT; total BIGINT:=0;
BEGIN
  IF jsonb_typeof(payments) IS DISTINCT FROM 'array' OR jsonb_array_length(payments)>20 OR direction NOT IN (-1,1) THEN RAISE EXCEPTION 'Invalid split payments'; END IF;
  FOR entry IN SELECT * FROM jsonb_array_elements(payments) LOOP
    amount:=private.finance_minor(entry->>'amountMinor');
    IF amount<=0 THEN RAISE EXCEPTION 'Payment must be greater than zero'; END IF;
    PERFORM private.finance_cash(document,(entry->>'accountId')::UUID,amount*direction);
    total:=total+amount;
  END LOOP;
  RETURN total;
END;
$$;
CREATE FUNCTION private.finance_outstanding(invoice UUID)
RETURNS BIGINT LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT d.total_paisa-COALESCE((SELECT sum(a.amount_paisa) FROM public.finance_allocations a
    WHERE a.organization_id=d.organization_id AND a.invoice_id=d.id),0)::BIGINT
  FROM public.finance_documents d WHERE d.id=invoice;
$$;
CREATE FUNCTION private.finance_apply_advance(document UUID, party UUID, requested BIGINT, customer BOOLEAN)
RETURNS VOID LANGUAGE plpgsql SET search_path='' AS $$
DECLARE doc public.finance_documents; source RECORD; available BIGINT; used BIGINT; remaining BIGINT:=requested; amount BIGINT;
BEGIN
  IF requested=0 THEN RETURN; END IF;
  IF requested<0 OR party IS NULL THEN RAISE EXCEPTION 'Advance needs a customer or supplier'; END IF;
  SELECT * INTO doc FROM public.finance_documents WHERE id=document;
  FOR source IN
    SELECT d.id,d.kind,d.total_paisa FROM public.finance_documents d
    WHERE d.organization_id=doc.organization_id AND (d.party_id=party OR d.kind='OPENING')
      AND d.business_date<=doc.business_date AND (d.job_id IS NULL OR d.job_id=doc.job_id)
      AND (d.kind='OPENING' OR (customer AND d.kind IN ('RECEIPT','SALE_RETURN','AGENCY_REFUND'))
        OR (NOT customer AND d.kind IN ('PAYMENT','PURCHASE_RETURN','PROVIDER_CREDIT')))
      AND NOT EXISTS(SELECT 1 FROM public.finance_documents r WHERE r.organization_id=d.organization_id AND r.reference_id=d.id AND r.kind='REVERSAL')
      AND NOT EXISTS(SELECT 1 FROM public.finance_documents r WHERE r.organization_id=d.organization_id AND r.reference_id=d.reference_id AND r.kind='REVERSAL' AND d.kind='PROVIDER_CREDIT')
    ORDER BY CASE WHEN d.job_id=doc.job_id THEN 0 ELSE 1 END,d.business_date,d.created_at,d.id
  LOOP
    SELECT COALESCE(sum(l.amount_paisa*(CASE WHEN customer THEN -1 ELSE 1 END)),0)::BIGINT INTO available
    FROM public.finance_journal_lines l JOIN public.finance_journals j ON j.id=l.journal_id
      JOIN public.finance_accounts a ON a.id=l.account_id
    WHERE j.document_id=source.id AND l.party_id=party AND a.code=CASE WHEN customer THEN '2100' ELSE '1300' END;
    available:=available+COALESCE((SELECT sum(a.amount_paisa) FROM public.finance_allocations a
      JOIN public.finance_documents i ON i.id=a.invoice_id WHERE a.organization_id=doc.organization_id
      AND a.payment_id=source.id AND a.event_id=source.id AND i.party_id=party
      AND ((customer AND i.kind IN ('SALE','AGENCY','OPENING_AR')) OR
        (NOT customer AND i.kind IN ('PURCHASE','ASSET_PURCHASE','AGENCY_AP','OPENING_AP')))),0)::BIGINT;
    IF source.kind='PROVIDER_CREDIT' THEN available:=source.total_paisa; END IF;
    SELECT COALESCE(sum(a.amount_paisa),0)::BIGINT INTO used FROM public.finance_allocations a
      JOIN public.finance_documents invoice ON invoice.id=a.invoice_id
      WHERE a.organization_id=doc.organization_id AND a.payment_id=source.id AND invoice.party_id=party
        AND ((customer AND invoice.kind IN ('SALE','AGENCY','OPENING_AR','CUSTOMER_REFUND')) OR
          (NOT customer AND invoice.kind IN ('PURCHASE','ASSET_PURCHASE','AGENCY_AP','OPENING_AP','SUPPLIER_REFUND')));
    amount:=least(remaining,greatest(available-used,0));
    IF amount>0 THEN
      INSERT INTO public.finance_allocations(organization_id,payment_id,event_id,invoice_id,amount_paisa)
        VALUES(doc.organization_id,source.id,document,document,amount);
      remaining:=remaining-amount;
    END IF;
    EXIT WHEN remaining=0;
  END LOOP;
  IF remaining<>0 THEN RAISE EXCEPTION 'Not enough unapplied advance for this party/job'; END IF;
  PERFORM private.finance_code(document,CASE WHEN customer THEN '2100' ELSE '1300' END,
    requested*(CASE WHEN customer THEN 1 ELSE -1 END),party);
END;
$$;
REVOKE ALL ON FUNCTION private.finance_minor(TEXT,BOOLEAN),private.finance_quantity(TEXT,BOOLEAN),
  private.finance_payments(UUID,JSONB,INTEGER),private.finance_outstanding(UUID),private.finance_apply_advance(UUID,UUID,BIGINT,BOOLEAN)
  FROM PUBLIC,anon,authenticated,service_role;

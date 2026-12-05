CREATE FUNCTION private.finance_refund_booking(shop UUID, operation UUID, payload JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE receipt JSONB; source public.finance_documents; payable public.finance_documents; document UUID; credit_source UUID;
  provider_amount BIGINT:=private.finance_minor(payload->>'providerRefundMinor'); fee BIGINT:=private.finance_minor(payload->>'feeRefundMinor');
  provider_used BIGINT; fee_used BIGINT; total BIGINT; customer_credit BIGINT; provider_credit BIGINT; cash BIGINT;
BEGIN
  receipt:=private.finance_begin(shop,operation,'AGENCY_REFUND',payload,'FINANCE');
  IF receipt IS NOT NULL THEN RETURN receipt; END IF;
  IF payload->>'providerConfirmed' IS DISTINCT FROM 'true' OR NULLIF(btrim(payload->>'reason'),'') IS NULL THEN
    RAISE EXCEPTION 'Confirm the provider refund and record the reason'; END IF;
  SELECT * INTO source FROM public.finance_documents WHERE organization_id=shop AND id=(payload->>'referenceId')::UUID AND kind='AGENCY';
  IF NOT FOUND OR source.business_date>(payload->>'businessDate')::DATE OR EXISTS(SELECT 1 FROM public.finance_documents r
    WHERE r.organization_id=shop AND r.reference_id=source.id AND r.kind='REVERSAL') THEN RAISE EXCEPTION 'Booking is unavailable'; END IF;
  SELECT COALESCE(sum((d.details->>'providerRefundMinor')::BIGINT),0),COALESCE(sum((d.details->>'feeRefundMinor')::BIGINT),0)
    INTO provider_used,fee_used FROM public.finance_documents d WHERE d.organization_id=shop AND d.reference_id=source.id AND d.kind='AGENCY_REFUND'
      AND NOT EXISTS(SELECT 1 FROM public.finance_documents r WHERE r.organization_id=shop AND r.reference_id=d.id AND r.kind='REVERSAL');
  IF provider_amount+provider_used>(source.details->>'providerMinor')::BIGINT OR fee+fee_used>(source.details->>'feeMinor')::BIGINT OR provider_amount+fee<=0 THEN
    RAISE EXCEPTION 'Refund exceeds the unrefunded booking amounts'; END IF;
  SELECT * INTO payable FROM public.finance_documents WHERE organization_id=shop AND reference_id=source.id AND kind='AGENCY_AP';
  total:=provider_amount+fee; customer_credit:=least(private.finance_outstanding(source.id),total);
  provider_credit:=least(COALESCE(private.finance_outstanding(payable.id),0),provider_amount);
  document:=private.finance_document(shop,operation,'AGENCY_REFUND',payload,source.party_id,total);
  PERFORM private.finance_code(document,'2000',provider_credit,payable.party_id);
  PERFORM private.finance_code(document,'1300',provider_amount-provider_credit,(source.details->>'providerId')::UUID);
  PERFORM private.finance_code(document,'4020',fee);
  IF provider_amount>provider_credit THEN
    credit_source:=private.finance_document(shop,gen_random_uuid(),'PROVIDER_CREDIT',
      jsonb_build_object('businessDate',payload->>'businessDate','referenceId',document),(source.details->>'providerId')::UUID,provider_amount-provider_credit);
  END IF;
  IF provider_credit>0 THEN INSERT INTO public.finance_allocations VALUES(shop,document,document,payable.id,provider_credit); END IF;
  IF customer_credit>0 THEN INSERT INTO public.finance_allocations VALUES(shop,document,document,source.id,customer_credit); END IF;
  PERFORM private.finance_code(document,'1100',-customer_credit,source.party_id);
  cash:=private.finance_payments(document,COALESCE(payload->'payments','[]'),-1);
  IF cash>total-customer_credit OR (source.party_id IS NULL AND cash<>total-customer_credit) THEN RAISE EXCEPTION 'Review the customer debt and cash refund'; END IF;
  PERFORM private.finance_code(document,'2100',-(total-customer_credit-cash),source.party_id);
  RETURN private.finance_finish(document);
END;
$$;
CREATE FUNCTION public.finance_refund_booking(p_org UUID,p_operation UUID,p_payload JSONB)
RETURNS JSONB LANGUAGE sql SET search_path='' AS $$ SELECT private.finance_refund_booking(p_org,p_operation,p_payload); $$;
REVOKE ALL ON FUNCTION private.finance_refund_booking(UUID,UUID,JSONB),public.finance_refund_booking(UUID,UUID,JSONB) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.finance_refund_booking(UUID,UUID,JSONB),public.finance_refund_booking(UUID,UUID,JSONB) TO authenticated;

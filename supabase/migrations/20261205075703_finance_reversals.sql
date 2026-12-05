CREATE FUNCTION private.finance_reverse(shop UUID, operation UUID, payload JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE receipt JSONB; source public.finance_documents; document UUID; movement RECORD; line RECORD; product public.finance_items;
BEGIN
  receipt:=private.finance_begin(shop,operation,'REVERSAL',payload,'OWNER');
  IF receipt IS NOT NULL THEN RETURN receipt; END IF;
  IF NULLIF(btrim(payload->>'reason'),'') IS NULL THEN RAISE EXCEPTION 'Reversal reason required'; END IF;
  SELECT * INTO source FROM public.finance_documents WHERE organization_id=shop AND id=(payload->>'referenceId')::UUID;
  IF NOT FOUND OR source.kind NOT IN ('SALE','PURCHASE','RECEIPT','PAYMENT','CUSTOMER_REFUND','SUPPLIER_REFUND','AGENCY','SALE_RETURN','PURCHASE_RETURN',
      'AGENCY_REFUND','STOCK_USE','STOCK_ADJUST','TRANSFER','EXPENSE','CAPITAL','DRAWING','LOAN_IN','LOAN_OUT',
      'ASSET_PURCHASE','DEPRECIATION','CASH_COUNT','ADJUSTMENT') OR source.business_date>(payload->>'businessDate')::DATE THEN
    RAISE EXCEPTION 'Choose a reversible source document'; END IF;
  IF EXISTS(SELECT 1 FROM public.finance_documents WHERE organization_id=shop AND reference_id=source.id AND kind='REVERSAL') THEN
    RAISE EXCEPTION 'Source has already been reversed'; END IF;
  IF EXISTS(SELECT 1 FROM public.finance_documents d WHERE d.organization_id=shop AND d.reference_id=source.id
    AND d.kind IN ('SALE_RETURN','PURCHASE_RETURN','AGENCY_REFUND') AND NOT EXISTS(SELECT 1 FROM public.finance_documents r
      WHERE r.organization_id=shop AND r.reference_id=d.id AND r.kind='REVERSAL')) THEN
    RAISE EXCEPTION 'Reverse dependent returns/refunds first'; END IF;
  IF EXISTS(SELECT 1 FROM public.finance_allocations a WHERE a.organization_id=shop AND a.event_id<>source.id
    AND (a.payment_id=source.id OR a.payment_id IN (SELECT id FROM public.finance_documents WHERE organization_id=shop AND reference_id=source.id AND kind='PROVIDER_CREDIT') OR a.invoice_id=source.id OR a.invoice_id IN
      (SELECT id FROM public.finance_documents WHERE organization_id=shop AND reference_id=source.id AND kind='AGENCY_AP'))
    GROUP BY a.payment_id,a.invoice_id HAVING sum(a.amount_paisa)>0) THEN
    RAISE EXCEPTION 'Resolve dependent payments or used advances before reversing'; END IF;
  FOR movement IN SELECT m.item_id,sum(m.quantity) quantity,sum(m.value_paisa)::BIGINT value
    FROM public.finance_stock_movements m WHERE m.organization_id=shop AND m.document_id=source.id GROUP BY m.item_id ORDER BY m.item_id
  LOOP
    IF EXISTS(SELECT 1 FROM public.finance_stock_movements m JOIN public.finance_documents d ON d.id=m.document_id
      WHERE m.organization_id=shop AND m.item_id=movement.item_id AND d.id<>source.id AND d.kind<>'REVERSAL'
      AND m.id>(SELECT max(s.id) FROM public.finance_stock_movements s WHERE s.organization_id=shop AND s.document_id=source.id AND s.item_id=m.item_id)
      AND NOT EXISTS(SELECT 1 FROM public.finance_documents r WHERE r.organization_id=shop AND r.reference_id=d.id AND r.kind='REVERSAL')) THEN
      RAISE EXCEPTION 'Later stock movements depend on this cost; reverse them first'; END IF;
  END LOOP;
  document:=private.finance_document(shop,operation,'REVERSAL',payload,source.party_id,source.total_paisa);
  FOR line IN SELECT l.account_id,l.party_id,l.amount_paisa FROM public.finance_journal_lines l
    JOIN public.finance_journals j ON j.id=l.journal_id WHERE l.organization_id=shop AND j.document_id=source.id
  LOOP PERFORM private.finance_line(document,line.account_id,-line.amount_paisa,line.party_id); END LOOP;
  INSERT INTO public.finance_allocations(organization_id,payment_id,event_id,invoice_id,amount_paisa)
    SELECT shop,a.payment_id,document,a.invoice_id,-a.amount_paisa FROM public.finance_allocations a WHERE a.organization_id=shop AND a.event_id=source.id;
  FOR movement IN SELECT m.item_id,sum(m.quantity) quantity,sum(m.value_paisa)::BIGINT value
    FROM public.finance_stock_movements m WHERE m.organization_id=shop AND m.document_id=source.id GROUP BY m.item_id ORDER BY m.item_id
  LOOP
    SELECT * INTO product FROM public.finance_items WHERE organization_id=shop AND id=movement.item_id FOR UPDATE;
    IF product.quantity-movement.quantity<0 OR product.value_paisa-movement.value<0 THEN RAISE EXCEPTION 'Reversal would invalidate stock'; END IF;
    UPDATE public.finance_items SET quantity=quantity-movement.quantity,value_paisa=value_paisa-movement.value,
      last_stock_date=(payload->>'businessDate')::DATE,version=version+1 WHERE organization_id=shop AND id=movement.item_id;
    INSERT INTO public.finance_stock_movements(organization_id,document_id,item_id,business_date,quantity,value_paisa,reason)
      VALUES(shop,document,movement.item_id,(payload->>'businessDate')::DATE,-movement.quantity,-movement.value,'REVERSAL');
  END LOOP;
  IF source.kind='ASSET_PURCHASE' THEN
    IF EXISTS(SELECT 1 FROM public.finance_assets WHERE organization_id=shop AND document_id=source.id AND depreciation_paisa<>0) THEN
      RAISE EXCEPTION 'Reverse equipment depreciation first'; END IF;
    UPDATE public.finance_assets SET active=false,version=version+1 WHERE organization_id=shop AND document_id=source.id;
  ELSIF source.kind='DEPRECIATION' THEN
    UPDATE public.finance_assets SET depreciation_paisa=depreciation_paisa-source.total_paisa,version=version+1
      WHERE organization_id=shop AND id=(source.details->>'assetId')::UUID;
  END IF;
  IF EXISTS(SELECT 1 FROM public.finance_journal_lines l JOIN public.finance_accounts a ON a.id=l.account_id
    WHERE l.organization_id=shop AND a.code='2200' GROUP BY l.party_id HAVING sum(l.amount_paisa)>0) THEN
    RAISE EXCEPTION 'Reversal would overpay a loan; reverse dependent repayments first'; END IF;
  IF source.kind='SALE' AND source.job_id IS NOT NULL THEN
    UPDATE public.finance_jobs SET status='READY',version=version+1 WHERE organization_id=shop AND id=source.job_id;
  END IF;
  RETURN private.finance_finish(document);
END;
$$;
CREATE FUNCTION public.finance_reverse(p_org UUID,p_operation UUID,p_payload JSONB)
RETURNS JSONB LANGUAGE sql SET search_path='' AS $$ SELECT private.finance_reverse(p_org,p_operation,p_payload); $$;
REVOKE ALL ON FUNCTION private.finance_reverse(UUID,UUID,JSONB),public.finance_reverse(UUID,UUID,JSONB) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.finance_reverse(UUID,UUID,JSONB),public.finance_reverse(UUID,UUID,JSONB) TO authenticated;

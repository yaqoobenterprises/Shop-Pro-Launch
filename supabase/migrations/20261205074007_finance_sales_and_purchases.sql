CREATE FUNCTION private.finance_post_trade(shop UUID, operation UUID, trade_kind TEXT, payload JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE receipt JSONB; document UUID; party UUID:=(payload->>'partyId')::UUID; provider UUID:=(payload->>'providerId')::UUID;
  entry JSONB; prepared JSONB:='[]'; product public.finance_items; job public.finance_jobs;
  quantity NUMERIC; entered NUMERIC; factor NUMERIC; rate BIGINT; discount BIGINT; line_total BIGINT; total BIGINT:=0; paid BIGINT; cost BIGINT;
  advance BIGINT:=private.finance_minor(COALESCE(payload->>'applyAdvanceMinor','0'));
  provider_value BIGINT; fee BIGINT; provider_bill UUID;
BEGIN
  IF trade_kind NOT IN ('SALE','PURCHASE','AGENCY') THEN RAISE EXCEPTION 'Unknown trade kind'; END IF;
  receipt:=private.finance_begin(shop,operation,trade_kind,payload,CASE WHEN trade_kind='PURCHASE' THEN 'FINANCE' ELSE 'WRITE' END);
  IF receipt IS NOT NULL THEN RETURN receipt; END IF;
  IF party IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.finance_parties WHERE organization_id=shop AND id=party AND active
      AND CASE WHEN trade_kind='PURCHASE' THEN supplier ELSE customer END) THEN RAISE EXCEPTION 'Invalid customer/supplier'; END IF;
  IF payload->>'jobId' IS NOT NULL THEN
    SELECT * INTO job FROM public.finance_jobs WHERE organization_id=shop AND id=(payload->>'jobId')::UUID FOR UPDATE;
    IF NOT FOUND OR trade_kind<>'SALE' OR job.status NOT IN ('OPEN','READY') OR job.version<>(payload->>'jobVersion')::INTEGER
      OR payload->>'jobVersion' IS NULL OR (job.party_id IS NOT NULL AND job.party_id IS DISTINCT FROM party) THEN
      RAISE EXCEPTION 'Job changed or does not match this completed sale'; END IF;
  END IF;
  IF trade_kind='AGENCY' THEN
    provider_value:=private.finance_minor(payload->>'providerMinor'); fee:=private.finance_minor(payload->>'feeMinor');
    total:=provider_value+fee;
    IF total<=0 OR NOT EXISTS(SELECT 1 FROM public.finance_parties WHERE organization_id=shop AND id=provider AND supplier AND active) THEN
      RAISE EXCEPTION 'Choose a ticket provider and valid booking amounts'; END IF;
  ELSE
    IF jsonb_typeof(payload->'lines') IS DISTINCT FROM 'array' OR jsonb_array_length(payload->'lines') NOT BETWEEN 1 AND 100 THEN
      RAISE EXCEPTION 'Add between one and 100 sale/purchase lines'; END IF;
    FOR entry IN SELECT * FROM jsonb_array_elements(payload->'lines') LOOP
      SELECT * INTO product FROM public.finance_items WHERE organization_id=shop AND id=(entry->>'itemId')::UUID AND active;
      IF NOT FOUND OR (trade_kind='SALE' AND product.kind='TONER') THEN RAISE EXCEPTION 'Choose an active item/service'; END IF;
      entered:=private.finance_quantity(entry->>'quantity'); rate:=private.finance_minor(entry->>'rateMinor');
      factor:=CASE WHEN COALESCE((entry->>'pack')::BOOLEAN,false) THEN product.pack_quantity ELSE 1 END;
      quantity:=entered*factor;
      IF quantity<>round(quantity,6) THEN RAISE EXCEPTION 'Pack conversion exceeds six decimal places'; END IF;
      discount:=private.finance_minor(COALESCE(entry->>'discountMinor','0'));
      line_total:=round(entered*rate)::BIGINT-discount;
      IF line_total<0 THEN RAISE EXCEPTION 'Discount exceeds this line amount'; END IF;
      total:=total+line_total;
      prepared:=prepared||jsonb_build_array(jsonb_build_object('itemId',product.id,'quantity',quantity::TEXT,
        'entered',entered::TEXT,'factor',factor::TEXT,'unit',CASE WHEN factor=1 THEN product.unit ELSE 'pack' END,
        'rate',rate::TEXT,'listed',round(product.price_paisa*factor)::BIGINT::TEXT,'discount',discount::TEXT,'total',line_total::TEXT,'name',product.name,'kind',product.kind));
    END LOOP;
  END IF;
  document:=private.finance_document(shop,operation,trade_kind,payload,party,total);
  IF trade_kind='AGENCY' THEN
    PERFORM private.finance_code(document,'2000',-provider_value,provider);
    PERFORM private.finance_code(document,'4020',-fee);
    IF provider_value>0 THEN
      provider_bill:=private.finance_document(shop,gen_random_uuid(),'AGENCY_AP',
        jsonb_build_object('businessDate',payload->>'businessDate','referenceId',document),provider,provider_value);
    END IF;
    INSERT INTO public.finance_document_lines(organization_id,document_id,description,quantity,rate_paisa,total_paisa)
      VALUES(shop,document,COALESCE(NULLIF(payload->>'description',''),'Ticket booking'),1,total,total);
  ELSE
    FOR entry IN SELECT * FROM jsonb_array_elements(prepared) LOOP
      quantity:=(entry->>'quantity')::NUMERIC; line_total:=(entry->>'total')::BIGINT; cost:=0;
      IF trade_kind='SALE' THEN
        PERFORM private.finance_code(document,CASE WHEN entry->>'kind'='SERVICE' THEN '4010' ELSE '4000' END,-line_total);
        IF entry->>'kind' IN ('GOODS','PAPER') THEN
          cost:=-private.finance_stock(document,(entry->>'itemId')::UUID,-quantity);
          PERFORM private.finance_code(document,'5000',cost); PERFORM private.finance_code(document,'1200',-cost);
        END IF;
      ELSE
        IF entry->>'kind' IN ('GOODS','PAPER') THEN
          cost:=private.finance_stock(document,(entry->>'itemId')::UUID,quantity,line_total);
          PERFORM private.finance_code(document,'1200',cost);
        ELSE PERFORM private.finance_code(document,'6000',line_total); END IF;
      END IF;
      INSERT INTO public.finance_document_lines(organization_id,document_id,item_id,description,quantity,entered_quantity,conversion_factor,entered_unit,rate_paisa,
        listed_rate_paisa,discount_paisa,total_paisa,cost_paisa)
      VALUES(shop,document,(entry->>'itemId')::UUID,entry->>'name',quantity,(entry->>'entered')::NUMERIC,(entry->>'factor')::NUMERIC,entry->>'unit',(entry->>'rate')::BIGINT,
        (entry->>'listed')::BIGINT,(entry->>'discount')::BIGINT,line_total,cost);
    END LOOP;
  END IF;
  paid:=private.finance_payments(document,COALESCE(payload->'payments','[]'),CASE WHEN trade_kind='PURCHASE' THEN -1 ELSE 1 END);
  IF paid+advance>total THEN RAISE EXCEPTION 'Payments exceed the bill; record an advance separately'; END IF;
  IF party IS NULL AND paid+advance<total THEN RAISE EXCEPTION 'A named customer/supplier is required for credit'; END IF;
  IF trade_kind='PURCHASE' AND party IS NULL THEN RAISE EXCEPTION 'Select the supplier for this purchase'; END IF;
  PERFORM private.finance_apply_advance(document,party,advance,trade_kind<>'PURCHASE');
  IF paid>0 THEN
    INSERT INTO public.finance_allocations(organization_id,payment_id,event_id,invoice_id,amount_paisa)
      VALUES(shop,document,document,document,paid);
  END IF;
  PERFORM private.finance_code(document,CASE WHEN trade_kind='PURCHASE' THEN '2000' ELSE '1100' END,
    (total-paid-advance)*CASE WHEN trade_kind='PURCHASE' THEN -1 ELSE 1 END,party);
  IF job.id IS NOT NULL THEN UPDATE public.finance_jobs SET status='DELIVERED',party_id=COALESCE(party_id,party),version=version+1 WHERE id=job.id AND organization_id=shop; END IF;
  RETURN private.finance_finish(document);
END;
$$;
CREATE FUNCTION public.finance_post_trade(p_org UUID,p_operation UUID,p_kind TEXT,p_payload JSONB)
RETURNS JSONB LANGUAGE sql SET search_path='' AS $$ SELECT private.finance_post_trade(p_org,p_operation,p_kind,p_payload); $$;
REVOKE ALL ON FUNCTION private.finance_post_trade(UUID,UUID,TEXT,JSONB),public.finance_post_trade(UUID,UUID,TEXT,JSONB) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.finance_post_trade(UUID,UUID,TEXT,JSONB),public.finance_post_trade(UUID,UUID,TEXT,JSONB) TO authenticated;

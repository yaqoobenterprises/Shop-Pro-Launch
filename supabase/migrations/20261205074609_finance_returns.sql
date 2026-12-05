CREATE FUNCTION private.finance_post_return(shop UUID, operation UUID, return_kind TEXT, payload JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE receipt JSONB; source public.finance_documents; source_line public.finance_document_lines; product public.finance_items;
  entry JSONB; prepared JSONB:='[]'; document UUID; quantity NUMERIC; returned_qty NUMERIC;
  returned_amount BIGINT; returned_cost BIGINT; amount BIGINT; cost BIGINT; stock_value BIGINT;
  total BIGINT:=0; credit BIGINT; refunded BIGINT; is_customer BOOLEAN:=return_kind='SALE_RETURN';
BEGIN
  IF return_kind NOT IN ('SALE_RETURN','PURCHASE_RETURN') THEN RAISE EXCEPTION 'Unknown return kind'; END IF;
  receipt:=private.finance_begin(shop,operation,return_kind,payload,'FINANCE');
  IF receipt IS NOT NULL THEN RETURN receipt; END IF;
  IF NULLIF(btrim(payload->>'reason'),'') IS NULL THEN RAISE EXCEPTION 'Return reason required'; END IF;
  SELECT * INTO source FROM public.finance_documents WHERE organization_id=shop AND id=(payload->>'referenceId')::UUID;
  IF NOT FOUND OR source.kind<>(CASE WHEN is_customer THEN 'SALE' ELSE 'PURCHASE' END)
    OR source.business_date>(payload->>'businessDate')::DATE
    OR EXISTS(SELECT 1 FROM public.finance_documents r WHERE r.organization_id=shop AND r.reference_id=source.id AND r.kind='REVERSAL') THEN
    RAISE EXCEPTION 'Choose an unreversed source sale/purchase'; END IF;
  IF jsonb_typeof(payload->'lines') IS DISTINCT FROM 'array' OR jsonb_array_length(payload->'lines') NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Choose source lines to return'; END IF;
  FOR entry IN SELECT * FROM jsonb_array_elements(payload->'lines') LOOP
    SELECT * INTO source_line FROM public.finance_document_lines WHERE organization_id=shop AND document_id=source.id AND id=(entry->>'lineId')::UUID;
    IF NOT FOUND THEN RAISE EXCEPTION 'Return line does not belong to the source bill'; END IF;
    quantity:=private.finance_quantity(entry->>'quantity');
    SELECT COALESCE(sum(r.quantity),0),COALESCE(sum(r.amount_paisa),0),COALESCE(sum(r.cost_paisa),0)
      INTO returned_qty,returned_amount,returned_cost FROM public.finance_return_lines r
      WHERE r.organization_id=shop AND r.source_line_id=source_line.id AND NOT EXISTS(SELECT 1 FROM public.finance_documents v
        WHERE v.organization_id=shop AND v.kind='REVERSAL' AND v.reference_id=r.document_id);
    IF quantity+returned_qty>source_line.quantity THEN RAISE EXCEPTION 'Return exceeds the unreturned source quantity'; END IF;
    amount:=CASE WHEN quantity+returned_qty=source_line.quantity THEN source_line.total_paisa-returned_amount
      ELSE least(round(source_line.total_paisa*quantity/source_line.quantity)::BIGINT,source_line.total_paisa-returned_amount) END;
    cost:=CASE WHEN quantity+returned_qty=source_line.quantity THEN source_line.cost_paisa-returned_cost
      ELSE least(round(source_line.cost_paisa*quantity/source_line.quantity)::BIGINT,source_line.cost_paisa-returned_cost) END;
    total:=total+amount;
    prepared:=prepared||jsonb_build_array(jsonb_build_object('lineId',source_line.id,'itemId',source_line.item_id,
      'quantity',quantity::TEXT,'amount',amount::TEXT,'cost',cost::TEXT));
  END LOOP;
  document:=private.finance_document(shop,operation,return_kind,payload,source.party_id,total);
  FOR entry IN SELECT * FROM jsonb_array_elements(prepared) LOOP
    SELECT * INTO product FROM public.finance_items WHERE organization_id=shop AND id=(entry->>'itemId')::UUID;
    quantity:=(entry->>'quantity')::NUMERIC; amount:=(entry->>'amount')::BIGINT; cost:=(entry->>'cost')::BIGINT;
    IF is_customer THEN
      PERFORM private.finance_code(document,CASE WHEN product.kind='SERVICE' THEN '4010' ELSE '4000' END,amount);
      IF product.kind IN ('GOODS','PAPER') THEN
        PERFORM private.finance_stock(document,product.id,quantity,cost);
        PERFORM private.finance_code(document,'1200',cost); PERFORM private.finance_code(document,'5000',-cost);
      END IF;
    ELSE
      IF product.kind IN ('GOODS','PAPER') THEN
        stock_value:=-private.finance_stock(document,product.id,-quantity);
        PERFORM private.finance_code(document,'1200',-stock_value);
        PERFORM private.finance_code(document,'5030',stock_value-amount);
      ELSE PERFORM private.finance_code(document,'6000',-amount); END IF;
    END IF;
    INSERT INTO public.finance_return_lines VALUES(shop,document,(entry->>'lineId')::UUID,quantity,amount,cost);
  END LOOP;
  credit:=least(private.finance_outstanding(source.id),total);
  refunded:=private.finance_payments(document,COALESCE(payload->'payments','[]'),CASE WHEN is_customer THEN -1 ELSE 1 END);
  IF refunded>total-credit THEN RAISE EXCEPTION 'Cash refund exceeds the amount after reducing the source debt'; END IF;
  PERFORM private.finance_code(document,CASE WHEN is_customer THEN '1100' ELSE '2000' END,credit*CASE WHEN is_customer THEN -1 ELSE 1 END,source.party_id);
  IF credit>0 THEN INSERT INTO public.finance_allocations VALUES(shop,document,document,source.id,credit); END IF;
  IF source.party_id IS NULL AND refunded<>total-credit THEN RAISE EXCEPTION 'Anonymous returns require the complete refund'; END IF;
  PERFORM private.finance_code(document,CASE WHEN is_customer THEN '2100' ELSE '1300' END,
    (total-credit-refunded)*CASE WHEN is_customer THEN -1 ELSE 1 END,source.party_id);
  RETURN private.finance_finish(document);
END;
$$;
CREATE FUNCTION public.finance_post_return(p_org UUID,p_operation UUID,p_kind TEXT,p_payload JSONB)
RETURNS JSONB LANGUAGE sql SET search_path='' AS $$ SELECT private.finance_post_return(p_org,p_operation,p_kind,p_payload); $$;
REVOKE ALL ON FUNCTION private.finance_post_return(UUID,UUID,TEXT,JSONB),public.finance_post_return(UUID,UUID,TEXT,JSONB) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.finance_post_return(UUID,UUID,TEXT,JSONB),public.finance_post_return(UUID,UUID,TEXT,JSONB) TO authenticated;

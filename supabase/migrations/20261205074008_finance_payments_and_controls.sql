CREATE FUNCTION private.finance_post_payment(shop UUID, operation UUID, payment_kind TEXT, payload JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE receipt JSONB; document UUID; party UUID:=(payload->>'partyId')::UUID; invoice public.finance_documents;
  entry JSONB; amount BIGINT; total BIGINT; allocated BIGINT:=0; is_customer BOOLEAN:=payment_kind IN ('RECEIPT','CUSTOMER_REFUND');
  is_refund BOOLEAN:=payment_kind IN ('CUSTOMER_REFUND','SUPPLIER_REFUND');
BEGIN
  IF payment_kind NOT IN ('RECEIPT','PAYMENT','CUSTOMER_REFUND','SUPPLIER_REFUND') THEN RAISE EXCEPTION 'Unknown payment kind'; END IF;
  receipt:=private.finance_begin(shop,operation,payment_kind,payload,CASE WHEN is_customer AND NOT is_refund THEN 'WRITE' ELSE 'FINANCE' END);
  IF receipt IS NOT NULL THEN RETURN receipt; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.finance_parties WHERE organization_id=shop AND id=party AND active
    AND CASE WHEN is_customer THEN finance_parties.customer ELSE supplier END) THEN RAISE EXCEPTION 'Choose a customer/supplier'; END IF;
  IF payload->>'jobId' IS NOT NULL AND (NOT is_customer OR NOT EXISTS(SELECT 1 FROM public.finance_jobs WHERE organization_id=shop
    AND id=(payload->>'jobId')::UUID AND party_id=party AND status IN ('OPEN','READY'))) THEN RAISE EXCEPTION 'Invalid job advance'; END IF;
  total:=private.finance_minor(payload->>'amountMinor');
  IF total<=0 THEN RAISE EXCEPTION 'Payment must be greater than zero'; END IF;
  document:=private.finance_document(shop,operation,payment_kind,payload,party,total);
  IF private.finance_payments(document,COALESCE(payload->'payments','[]'),(CASE WHEN is_customer THEN 1 ELSE -1 END)*(CASE WHEN is_refund THEN -1 ELSE 1 END))<>total THEN
    RAISE EXCEPTION 'Split payment total does not match'; END IF;
  IF jsonb_typeof(COALESCE(payload->'allocations','[]')) IS DISTINCT FROM 'array' OR jsonb_array_length(COALESCE(payload->'allocations','[]'))>100 THEN RAISE EXCEPTION 'Invalid allocations'; END IF;
  IF is_refund THEN
    IF jsonb_array_length(COALESCE(payload->'allocations','[]'))<>0 OR NULLIF(btrim(payload->>'reason'),'') IS NULL THEN RAISE EXCEPTION 'Advance refunds require a reason and no invoice allocations'; END IF;
    PERFORM private.finance_apply_advance(document,party,total,is_customer);
    RETURN private.finance_finish(document);
  END IF;
  FOR entry IN SELECT * FROM jsonb_array_elements(COALESCE(payload->'allocations','[]')) LOOP
    SELECT * INTO invoice FROM public.finance_documents WHERE organization_id=shop AND id=(entry->>'invoiceId')::UUID;
    IF NOT FOUND OR invoice.party_id IS DISTINCT FROM party OR invoice.business_date>(payload->>'businessDate')::DATE
      OR (is_customer AND invoice.kind NOT IN ('SALE','AGENCY','OPENING_AR'))
      OR (NOT is_customer AND invoice.kind NOT IN ('PURCHASE','ASSET_PURCHASE','OPENING_AP','AGENCY_AP'))
      OR EXISTS(SELECT 1 FROM public.finance_documents r WHERE r.organization_id=shop AND r.reference_id=invoice.reference_id AND r.kind='REVERSAL' AND invoice.kind IN ('AGENCY_AP','OPENING_AR','OPENING_AP'))
      OR EXISTS(SELECT 1 FROM public.finance_documents r WHERE r.organization_id=shop AND r.reference_id=invoice.id AND r.kind='REVERSAL') THEN
      RAISE EXCEPTION 'Invoice does not match this party/payment'; END IF;
    amount:=private.finance_minor(entry->>'amountMinor');
    IF amount<=0 OR amount>private.finance_outstanding(invoice.id) THEN RAISE EXCEPTION 'Allocation exceeds the unpaid invoice'; END IF;
    allocated:=allocated+amount;
    INSERT INTO public.finance_allocations(organization_id,payment_id,event_id,invoice_id,amount_paisa)
      VALUES(shop,document,document,invoice.id,amount);
  END LOOP;
  IF allocated>total OR (payload->>'jobId' IS NOT NULL AND allocated>0) THEN RAISE EXCEPTION 'Invalid payment allocation total'; END IF;
  PERFORM private.finance_code(document,CASE WHEN is_customer THEN '1100' ELSE '2000' END,allocated*CASE WHEN is_customer THEN -1 ELSE 1 END,party);
  PERFORM private.finance_code(document,CASE WHEN is_customer THEN '2100' ELSE '1300' END,(total-allocated)*CASE WHEN is_customer THEN -1 ELSE 1 END,party);
  RETURN private.finance_finish(document);
END;
$$;
CREATE FUNCTION public.finance_post_payment(p_org UUID,p_operation UUID,p_kind TEXT,p_payload JSONB)
RETURNS JSONB LANGUAGE sql SET search_path='' AS $$ SELECT private.finance_post_payment(p_org,p_operation,p_kind,p_payload); $$;
REVOKE ALL ON FUNCTION private.finance_post_payment(UUID,UUID,TEXT,JSONB),public.finance_post_payment(UUID,UUID,TEXT,JSONB) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.finance_post_payment(UUID,UUID,TEXT,JSONB),public.finance_post_payment(UUID,UUID,TEXT,JSONB) TO authenticated;

CREATE FUNCTION private.finance_post_control(shop UUID, operation UUID, control_kind TEXT, payload JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE receipt JSONB; document UUID; entry JSONB; account public.finance_accounts; product public.finance_items;
  amount BIGINT; value_change BIGINT; total BIGINT:=0; counted BIGINT; expected BIGINT; quantity NUMERIC;
  party UUID:=(payload->>'partyId')::UUID; child UUID; asset public.finance_assets; actor UUID;
BEGIN
  IF control_kind NOT IN ('OPENING','ADJUSTMENT','STOCK_USE','STOCK_ADJUST','TRANSFER','EXPENSE','CAPITAL','DRAWING',
    'LOAN_IN','LOAN_OUT','ASSET_PURCHASE','DEPRECIATION','CASH_COUNT') THEN RAISE EXCEPTION 'Unknown control operation'; END IF;
  receipt:=private.finance_begin(shop,operation,control_kind,payload,
    CASE WHEN control_kind IN ('STOCK_USE','EXPENSE','CASH_COUNT') THEN 'WRITE' WHEN control_kind='TRANSFER' THEN 'FINANCE' ELSE 'OWNER' END);
  IF receipt IS NOT NULL THEN RETURN receipt; END IF;
  actor:=auth.uid();
  amount:=private.finance_minor(COALESCE(payload->>'amountMinor','0'));
  document:=private.finance_document(shop,operation,control_kind,payload,party,amount);
  IF control_kind IN ('OPENING','ADJUSTMENT') THEN
    IF control_kind='OPENING' AND payload->>'verified' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Verify opening balances before activation'; END IF;
    IF control_kind='OPENING' AND payload->>'legacyReviewed' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Review pending historical work on every device before activation'; END IF;
    IF jsonb_typeof(COALESCE(payload->'journal','[]')) IS DISTINCT FROM 'array' OR jsonb_array_length(COALESCE(payload->'journal','[]')) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Add a bounded opening/adjustment journal'; END IF;
    IF control_kind='ADJUSTMENT' AND NULLIF(btrim(payload->>'reason'),'') IS NULL THEN RAISE EXCEPTION 'Adjustment reason required'; END IF;
    FOR entry IN SELECT * FROM jsonb_array_elements(COALESCE(payload->'journal','[]')) LOOP
      SELECT * INTO account FROM public.finance_accounts WHERE organization_id=shop AND id=(entry->>'accountId')::UUID AND active;
      IF NOT FOUND OR account.code IN ('1200','1500','1590') OR (control_kind='OPENING' AND account.kind IN ('INCOME','EXPENSE')) OR (control_kind='ADJUSTMENT' AND account.code IN ('1100','1300','2000','2100')) THEN
        RAISE EXCEPTION 'Use the corresponding stock, asset or party workflow for this account'; END IF;
      amount:=private.finance_minor(entry->>'amountMinor',true);
      IF control_kind='OPENING' AND ((account.code IN ('1100','1300') AND amount<0) OR (account.code IN ('2000','2100','2200') AND amount>0)) THEN
        RAISE EXCEPTION 'Opening party balance has the wrong direction'; END IF;
      PERFORM private.finance_line(document,account.id,amount,(entry->>'partyId')::UUID);
      IF control_kind='OPENING' AND amount<>0 AND account.code IN ('1100','2000') THEN
        child:=private.finance_document(shop,gen_random_uuid(),CASE WHEN account.code='1100' THEN 'OPENING_AR' ELSE 'OPENING_AP' END,
          jsonb_build_object('businessDate',payload->>'businessDate','referenceId',document,'dueDate',entry->>'dueDate'),(entry->>'partyId')::UUID,abs(amount));
      END IF;
    END LOOP;
    IF control_kind='OPENING' THEN
      FOR entry IN SELECT * FROM jsonb_array_elements(COALESCE(payload->'stock','[]')) LOOP
        quantity:=private.finance_quantity(entry->>'quantity'); amount:=private.finance_minor(entry->>'valueMinor');
        PERFORM private.finance_stock(document,(entry->>'itemId')::UUID,quantity,amount);
        PERFORM private.finance_code(document,'1200',amount);
      END LOOP;
      FOR entry IN SELECT * FROM jsonb_array_elements(COALESCE(payload->'assets','[]')) LOOP
        amount:=private.finance_minor(entry->>'costMinor'); counted:=private.finance_minor(COALESCE(entry->>'depreciationMinor','0'));
        INSERT INTO public.finance_assets(organization_id,name,acquisition_date,cost_paisa,depreciation_paisa,document_id)
          VALUES(shop,entry->>'name',(entry->>'acquisitionDate')::DATE,amount,counted,document);
        PERFORM private.finance_code(document,'1500',amount); PERFORM private.finance_code(document,'1590',-counted);
      END LOOP;
      UPDATE public.finance_settings SET state='ACTIVE' WHERE organization_id=shop;
    END IF;
  ELSIF control_kind IN ('STOCK_USE','STOCK_ADJUST') THEN
    IF jsonb_typeof(payload->'lines') IS DISTINCT FROM 'array' OR jsonb_array_length(payload->'lines') NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Add stock usage/correction lines'; END IF;
    IF control_kind='STOCK_ADJUST' AND NULLIF(btrim(payload->>'reason'),'') IS NULL THEN RAISE EXCEPTION 'Stock correction reason required'; END IF;
    FOR entry IN SELECT * FROM jsonb_array_elements(COALESCE(payload->'lines','[]')) LOOP
      SELECT * INTO product FROM public.finance_items WHERE organization_id=shop AND id=(entry->>'itemId')::UUID;
      IF control_kind='STOCK_USE' AND product.kind IS DISTINCT FROM 'PAPER' THEN RAISE EXCEPTION 'Daily paper use requires a paper stock item'; END IF;
      quantity:=private.finance_quantity(entry->>'quantity');
      IF control_kind='STOCK_ADJUST' AND COALESCE(entry->>'direction','') NOT IN ('IN','OUT') THEN RAISE EXCEPTION 'Choose stock IN or OUT'; END IF;
      IF control_kind='STOCK_ADJUST' AND entry->>'direction'='IN' THEN
        amount:=private.finance_minor(entry->>'valueMinor');
        value_change:=private.finance_stock(document,product.id,quantity,amount);
      ELSE value_change:=private.finance_stock(document,product.id,-quantity); END IF;
      PERFORM private.finance_code(document,'1200',value_change);
      PERFORM private.finance_code(document,CASE WHEN control_kind='STOCK_USE' THEN '5010' ELSE '5020' END,-value_change);
    END LOOP;
  ELSIF control_kind='TRANSFER' THEN
    IF amount<=0 OR payload->>'fromAccountId'=payload->>'toAccountId' THEN RAISE EXCEPTION 'Choose different payment accounts and a positive amount'; END IF;
    PERFORM private.finance_cash(document,(payload->>'fromAccountId')::UUID,-amount);
    PERFORM private.finance_cash(document,(payload->>'toAccountId')::UUID,amount);
  ELSIF control_kind IN ('EXPENSE','CAPITAL','DRAWING','LOAN_IN','LOAN_OUT') THEN
    IF amount<=0 THEN RAISE EXCEPTION 'Amount must be greater than zero'; END IF;
    IF control_kind IN ('LOAN_IN','LOAN_OUT') AND party IS NULL THEN RAISE EXCEPTION 'Name the lender'; END IF;
    total:=private.finance_payments(document,COALESCE(payload->'payments','[]'),CASE WHEN control_kind IN ('CAPITAL','LOAN_IN') THEN 1 ELSE -1 END);
    IF total<>amount THEN RAISE EXCEPTION 'Payments must match the amount'; END IF;
    IF control_kind='LOAN_OUT' THEN
      counted:=private.finance_minor(COALESCE(payload->>'interestMinor','0'));
      IF counted>amount THEN RAISE EXCEPTION 'Interest exceeds payment'; END IF;
      SELECT -COALESCE(sum(l.amount_paisa),0)::BIGINT INTO expected FROM public.finance_journal_lines l
        JOIN public.finance_accounts a ON a.id=l.account_id WHERE l.organization_id=shop AND l.party_id=party AND a.code='2200';
      IF amount-counted>expected THEN RAISE EXCEPTION 'Principal repayment exceeds lender balance'; END IF;
      PERFORM private.finance_code(document,'2200',amount-counted,party); PERFORM private.finance_code(document,'6200',counted);
    ELSE
      PERFORM private.finance_code(document,CASE control_kind WHEN 'EXPENSE' THEN '6000' WHEN 'CAPITAL' THEN '3100'
        WHEN 'DRAWING' THEN '3200' ELSE '2200' END,amount*CASE WHEN control_kind IN ('CAPITAL','LOAN_IN') THEN -1 ELSE 1 END,party);
    END IF;
  ELSIF control_kind='ASSET_PURCHASE' THEN
    IF amount<=0 THEN RAISE EXCEPTION 'Equipment cost must be positive'; END IF;
    INSERT INTO public.finance_assets(organization_id,name,acquisition_date,cost_paisa,document_id)
      VALUES(shop,btrim(payload->>'name'),(payload->>'businessDate')::DATE,amount,document);
    PERFORM private.finance_code(document,'1500',amount);
    total:=private.finance_payments(document,COALESCE(payload->'payments','[]'),-1);
    IF total>amount THEN RAISE EXCEPTION 'Asset payments exceed cost'; END IF;
    PERFORM private.finance_code(document,'2000',total-amount,party);
    IF total>0 THEN INSERT INTO public.finance_allocations VALUES(shop,document,document,document,total); END IF;
  ELSIF control_kind='DEPRECIATION' THEN
    SELECT * INTO asset FROM public.finance_assets WHERE organization_id=shop AND id=(payload->>'assetId')::UUID AND active FOR UPDATE;
    IF NOT FOUND OR amount<=0 OR amount>asset.cost_paisa-asset.depreciation_paisa THEN RAISE EXCEPTION 'Invalid depreciation amount'; END IF;
    UPDATE public.finance_assets SET depreciation_paisa=depreciation_paisa+amount,version=version+1 WHERE id=asset.id;
    PERFORM private.finance_code(document,'6100',amount); PERFORM private.finance_code(document,'1590',-amount);
  ELSIF control_kind='CASH_COUNT' THEN
    IF jsonb_typeof(payload->'counts') IS DISTINCT FROM 'array' OR jsonb_array_length(payload->'counts') NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'Add account counts'; END IF;
    FOR entry IN SELECT * FROM jsonb_array_elements(COALESCE(payload->'counts','[]')) LOOP
      SELECT * INTO account FROM public.finance_accounts WHERE organization_id=shop AND id=(entry->>'accountId')::UUID AND payment AND active;
      IF NOT FOUND THEN RAISE EXCEPTION 'Choose an active payment account'; END IF;
      counted:=private.finance_minor(entry->>'countedMinor');
      SELECT COALESCE(sum(l.amount_paisa),0)::BIGINT INTO expected FROM public.finance_journal_lines l
        JOIN public.finance_journals j ON j.id=l.journal_id JOIN public.finance_documents d ON d.id=j.document_id
        WHERE l.organization_id=shop AND l.account_id=account.id AND d.business_date<=(payload->>'businessDate')::DATE;
      INSERT INTO public.finance_cash_counts VALUES(shop,document,account.id,expected,counted);
    END LOOP;
  END IF;
  RETURN private.finance_finish(document);
END;
$$;
CREATE FUNCTION public.finance_post_control(p_org UUID,p_operation UUID,p_kind TEXT,p_payload JSONB)
RETURNS JSONB LANGUAGE sql SET search_path='' AS $$ SELECT private.finance_post_control(p_org,p_operation,p_kind,p_payload); $$;
REVOKE ALL ON FUNCTION private.finance_post_control(UUID,UUID,TEXT,JSONB),public.finance_post_control(UUID,UUID,TEXT,JSONB) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.finance_post_control(UUID,UUID,TEXT,JSONB),public.finance_post_control(UUID,UUID,TEXT,JSONB) TO authenticated;

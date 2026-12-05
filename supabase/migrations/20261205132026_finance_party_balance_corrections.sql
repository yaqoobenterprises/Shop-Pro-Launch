-- Corrections preserve source invoices and the AR/AP allocation subledgers.
CREATE FUNCTION private.finance_adjust_balance(shop UUID,operation UUID,adjustment_kind TEXT,payload JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE receipt JSONB; source public.finance_documents; document UUID; child UUID; amount BIGINT; signed_amount BIGINT;
  customer BOOLEAN; opening BOOLEAN:=adjustment_kind='OPENING_CORRECTION'; increase BOOLEAN:=COALESCE((payload->>'increase')::BOOLEAN,false);
BEGIN
  IF adjustment_kind NOT IN ('OPENING_CORRECTION','BALANCE_CREDIT') THEN RAISE EXCEPTION 'Unknown balance correction'; END IF;
  receipt:=private.finance_begin(shop,operation,adjustment_kind,payload,'OWNER'); IF receipt IS NOT NULL THEN RETURN receipt; END IF;
  amount:=private.finance_minor(payload->>'amountMinor');
  IF amount<=0 OR length(btrim(COALESCE(payload->>'reason','')))<3 THEN RAISE EXCEPTION 'Enter a positive correction and explain its reason'; END IF;
  IF (opening AND payload->>'verified' IS DISTINCT FROM 'true') OR (NOT opening AND payload->>'waiverConfirmed' IS DISTINCT FROM 'true') THEN RAISE EXCEPTION 'Confirm the correction or debt waiver'; END IF;
  SELECT * INTO source FROM public.finance_documents WHERE organization_id=shop AND id=(payload->>'referenceId')::UUID;
  IF NOT FOUND OR source.party_id IS NULL OR source.business_date>(payload->>'businessDate')::DATE
    OR (opening AND source.kind NOT IN ('OPENING_AR','OPENING_AP'))
    OR (NOT opening AND source.kind NOT IN ('SALE','AGENCY','PURCHASE','ASSET_PURCHASE','AGENCY_AP','OPENING_AR','OPENING_AP'))
    OR EXISTS(SELECT 1 FROM public.finance_documents r WHERE r.organization_id=shop AND r.kind='REVERSAL'
      AND r.reference_id=CASE WHEN source.kind IN ('AGENCY_AP','OPENING_AR','OPENING_AP') THEN source.reference_id ELSE source.id END) THEN
    RAISE EXCEPTION 'Choose an unreversed customer or supplier bill in this shop'; END IF;
  IF NOT opening AND increase THEN RAISE EXCEPTION 'A debt waiver only reduces an unpaid balance'; END IF;
  IF NOT increase AND amount>private.finance_outstanding(source.id) THEN
    RAISE EXCEPTION 'Reduction exceeds this unpaid bill. Review or reverse related collections before correcting settled opening amounts'; END IF;
  customer:=source.kind IN ('SALE','AGENCY','OPENING_AR');
  document:=private.finance_document(shop,operation,adjustment_kind,payload,source.party_id,amount);
  signed_amount:=amount*(CASE WHEN customer THEN 1 ELSE -1 END)*(CASE WHEN increase THEN 1 ELSE -1 END);
  PERFORM private.finance_code(document,CASE WHEN customer THEN '1100' ELSE '2000' END,signed_amount,source.party_id);
  PERFORM private.finance_code(document,CASE WHEN opening THEN '3000' WHEN customer THEN '6300' ELSE '4030' END,-signed_amount);
  IF increase THEN
    child:=private.finance_document(shop,gen_random_uuid(),source.kind,
      jsonb_build_object('businessDate',payload->>'businessDate','referenceId',document,'dueDate',source.due_date),source.party_id,amount);
  ELSE
    INSERT INTO public.finance_allocations(organization_id,payment_id,event_id,invoice_id,amount_paisa)
      VALUES(shop,document,document,source.id,amount);
  END IF;
  RETURN private.finance_finish(document);
END;
$$;
CREATE FUNCTION public.finance_adjust_balance(p_org UUID,p_operation UUID,p_kind TEXT,p_payload JSONB)
RETURNS JSONB LANGUAGE sql SET search_path='' AS $$ SELECT private.finance_adjust_balance(p_org,p_operation,p_kind,p_payload); $$;
REVOKE ALL ON FUNCTION private.finance_adjust_balance(UUID,UUID,TEXT,JSONB),public.finance_adjust_balance(UUID,UUID,TEXT,JSONB) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.finance_adjust_balance(UUID,UUID,TEXT,JSONB),public.finance_adjust_balance(UUID,UUID,TEXT,JSONB) TO authenticated;
INSERT INTO public.finance_accounts(organization_id,code,name,kind)
  SELECT s.organization_id,a.code,a.name,a.kind FROM public.finance_settings s CROSS JOIN
    (VALUES('6300','Uncollectible customer balances','EXPENSE'),('4030','Supplier debts waived','INCOME')) a(code,name,kind)
  ON CONFLICT(organization_id,code) DO NOTHING;

CREATE OR REPLACE FUNCTION private.finance_initialize(shop UUID, cutover DATE, fiscal_month INTEGER)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor UUID; settings public.finance_settings;
BEGIN
  actor:=private.finance_actor(shop,'OWNER');
  PERFORM 1 FROM public.organizations WHERE id=shop FOR KEY SHARE;
  actor:=private.finance_actor(shop,'OWNER');
  IF cutover IS NULL OR cutover>(now() AT TIME ZONE 'Asia/Karachi')::DATE OR fiscal_month NOT BETWEEN 1 AND 12 THEN
    RAISE EXCEPTION 'Choose a valid cutover date and fiscal year'; END IF;
  INSERT INTO public.finance_settings(organization_id,cutover_date,fiscal_start_month,created_by)
    VALUES(shop,cutover,fiscal_month,actor) ON CONFLICT(organization_id) DO NOTHING;
  SELECT * INTO settings FROM public.finance_settings WHERE organization_id=shop FOR UPDATE;
  IF settings.cutover_date<>cutover OR settings.fiscal_start_month<>fiscal_month THEN
    RAISE EXCEPTION 'Setup already exists with different settings'; END IF;
  INSERT INTO public.finance_accounts(organization_id,code,name,kind,payment,payment_kind)
  SELECT shop,code,name,kind,payment,CASE code WHEN '1000' THEN 'CASH' WHEN '1010' THEN 'BANK' WHEN '1020' THEN 'WALLET' END FROM (VALUES
    ('1000','Cash drawer','ASSET',true),('1010','Business bank','ASSET',true),('1020','Digital wallet','ASSET',true),
    ('1100','Customer receivables','ASSET',false),('1200','Inventory','ASSET',false),('1300','Supplier advances','ASSET',false),
    ('1500','Equipment','ASSET',false),('1590','Accumulated depreciation','ASSET',false),
    ('2000','Supplier payables','LIABILITY',false),('2100','Customer advances','LIABILITY',false),('2200','Loans payable','LIABILITY',false),
    ('3000','Opening equity','EQUITY',false),('3100','Owner capital','EQUITY',false),('3200','Owner drawings','EQUITY',false),
    ('4000','Goods sales','INCOME',false),('4010','Service income','INCOME',false),('4020','Booking commission','INCOME',false),
    ('5000','Cost of goods sold','EXPENSE',false),('5010','Paper consumed','EXPENSE',false),('5020','Stock losses','EXPENSE',false),
    ('5030','Purchase return cost difference','EXPENSE',false),('6000','Operating expenses','EXPENSE',false),
    ('6300','Uncollectible customer balances','EXPENSE',false),('4030','Supplier debts waived','INCOME',false),
    ('6100','Depreciation expense','EXPENSE',false),('6200','Loan interest','EXPENSE',false)
  ) a(code,name,kind,payment) ON CONFLICT(organization_id,code) DO NOTHING;
  RETURN jsonb_build_object('state',settings.state,'cutoverDate',settings.cutover_date,'fiscalStartMonth',settings.fiscal_start_month);
END;
$$;

CREATE OR REPLACE FUNCTION private.finance_reverse(shop UUID, operation UUID, payload JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE receipt JSONB; source public.finance_documents; document UUID; movement RECORD; line RECORD; product public.finance_items;
BEGIN
  receipt:=private.finance_begin(shop,operation,'REVERSAL',payload,'OWNER');
  IF receipt IS NOT NULL THEN RETURN receipt; END IF;
  IF NULLIF(btrim(payload->>'reason'),'') IS NULL THEN RAISE EXCEPTION 'Reversal reason required'; END IF;
  SELECT * INTO source FROM public.finance_documents WHERE organization_id=shop AND id=(payload->>'referenceId')::UUID;
  IF NOT FOUND OR source.kind NOT IN ('SALE','PURCHASE','RECEIPT','PAYMENT','CUSTOMER_REFUND','SUPPLIER_REFUND','AGENCY','SALE_RETURN','PURCHASE_RETURN',
      'AGENCY_REFUND','STOCK_USE','STOCK_ADJUST','TRANSFER','EXPENSE','CAPITAL','DRAWING','LOAN_IN','LOAN_OUT',
      'ASSET_PURCHASE','DEPRECIATION','CASH_COUNT','ADJUSTMENT','OPENING_CORRECTION','BALANCE_CREDIT') OR source.business_date>(payload->>'businessDate')::DATE THEN
    RAISE EXCEPTION 'Choose a reversible source document'; END IF;
  IF EXISTS(SELECT 1 FROM public.finance_documents WHERE organization_id=shop AND reference_id=source.id AND kind='REVERSAL') THEN
    RAISE EXCEPTION 'Source has already been reversed'; END IF;
  IF EXISTS(SELECT 1 FROM public.finance_documents d WHERE d.organization_id=shop AND d.reference_id=source.id
    AND d.kind IN ('SALE_RETURN','PURCHASE_RETURN','AGENCY_REFUND') AND NOT EXISTS(SELECT 1 FROM public.finance_documents r
      WHERE r.organization_id=shop AND r.reference_id=d.id AND r.kind='REVERSAL')) THEN
    RAISE EXCEPTION 'Reverse dependent returns/refunds first'; END IF;
  IF EXISTS(SELECT 1 FROM public.finance_allocations a WHERE a.organization_id=shop AND a.event_id<>source.id
    AND (a.payment_id=source.id OR a.payment_id IN (SELECT id FROM public.finance_documents WHERE organization_id=shop AND reference_id=source.id AND kind='PROVIDER_CREDIT') OR a.invoice_id=source.id OR a.invoice_id IN
      (SELECT id FROM public.finance_documents WHERE organization_id=shop AND reference_id=source.id AND kind IN ('AGENCY_AP','OPENING_AR','OPENING_AP')))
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

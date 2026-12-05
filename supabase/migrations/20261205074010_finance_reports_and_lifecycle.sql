CREATE FUNCTION private.finance_initialize(shop UUID, cutover DATE, fiscal_month INTEGER)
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
    ('6100','Depreciation expense','EXPENSE',false),('6200','Loan interest','EXPENSE',false)
  ) a(code,name,kind,payment) ON CONFLICT(organization_id,code) DO NOTHING;
  RETURN jsonb_build_object('state',settings.state,'cutoverDate',settings.cutover_date,'fiscalStartMonth',settings.fiscal_start_month);
END;
$$;
CREATE FUNCTION public.finance_initialize(p_org UUID,p_cutover DATE,p_fiscal_month INTEGER)
RETURNS JSONB LANGUAGE sql SET search_path='' AS $$ SELECT private.finance_initialize(p_org,p_cutover,p_fiscal_month); $$;
REVOKE ALL ON FUNCTION private.finance_initialize(UUID,DATE,INTEGER),public.finance_initialize(UUID,DATE,INTEGER) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.finance_initialize(UUID,DATE,INTEGER),public.finance_initialize(UUID,DATE,INTEGER) TO authenticated;

CREATE FUNCTION private.finance_save_record(shop UUID, record_kind TEXT, record_id UUID, expected_version INTEGER, data JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor UUID; result JSONB; target UUID:=COALESCE(record_id,gen_random_uuid()); changed INTEGER;
  required_role TEXT:=CASE WHEN record_kind='JOB' OR (record_kind='PARTY' AND record_id IS NULL AND data->>'supplier' IS DISTINCT FROM 'true') THEN 'WRITE' ELSE 'FINANCE' END;
BEGIN
  actor:=private.finance_actor(shop,required_role);
  PERFORM 1 FROM public.organizations WHERE id=shop FOR KEY SHARE;
  actor:=private.finance_actor(shop,required_role);
  PERFORM 1 FROM public.finance_settings WHERE organization_id=shop FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Initialize accounting setup first'; END IF;
  IF record_kind='PARTY' THEN
    IF record_id IS NULL THEN
      INSERT INTO public.finance_parties(id,organization_id,name,customer,supplier,phone,terms_days)
      VALUES(target,shop,btrim(data->>'name'),COALESCE((data->>'customer')::BOOLEAN,false),COALESCE((data->>'supplier')::BOOLEAN,false),
        COALESCE(data->>'phone',''),(data->>'termsDays')::INTEGER) RETURNING to_jsonb(finance_parties) INTO result;
    ELSE
      UPDATE public.finance_parties SET name=btrim(data->>'name'),phone=COALESCE(data->>'phone',''),
        terms_days=(data->>'termsDays')::INTEGER,active=COALESCE((data->>'active')::BOOLEAN,true),version=version+1
        WHERE id=target AND organization_id=shop AND version=expected_version RETURNING to_jsonb(finance_parties) INTO result;
    END IF;
  ELSIF record_kind='ITEM' THEN
    IF record_id IS NULL THEN
      INSERT INTO public.finance_items(id,organization_id,name,kind,unit,pack_quantity,price_paisa,low_stock,toner_level)
      VALUES(target,shop,btrim(data->>'name'),data->>'kind',COALESCE(NULLIF(data->>'unit',''),'piece'),
        private.finance_quantity(COALESCE(data->>'packQuantity','1')),private.finance_minor(COALESCE(data->>'priceMinor','0')),
        private.finance_quantity(COALESCE(data->>'lowStock','0'),true),data->>'tonerLevel') RETURNING to_jsonb(finance_items) INTO result;
    ELSE
      UPDATE public.finance_items SET name=btrim(data->>'name'),price_paisa=private.finance_minor(data->>'priceMinor'),
        low_stock=private.finance_quantity(COALESCE(data->>'lowStock','0'),true),toner_level=data->>'tonerLevel',
        last_replaced=(data->>'lastReplaced')::DATE,active=COALESCE((data->>'active')::BOOLEAN,true),version=version+1
        WHERE id=target AND organization_id=shop AND version=expected_version RETURNING to_jsonb(finance_items) INTO result;
    END IF;
  ELSIF record_kind='JOB' THEN
    IF NOT EXISTS(SELECT 1 FROM public.finance_parties WHERE organization_id=shop AND id=(data->>'partyId')::UUID AND customer AND active)
      AND data->>'partyId' IS NOT NULL THEN RAISE EXCEPTION 'Choose an active customer'; END IF;
    IF record_id IS NULL THEN
      INSERT INTO public.finance_jobs(id,organization_id,party_id,title,due_date,notes,created_by)
      VALUES(target,shop,(data->>'partyId')::UUID,btrim(data->>'title'),(data->>'dueDate')::DATE,COALESCE(data->>'notes',''),actor)
      RETURNING to_jsonb(finance_jobs) INTO result;
    ELSE
      IF data->>'status' NOT IN ('OPEN','READY','CANCELLED') THEN RAISE EXCEPTION 'Delivery is recorded by posting the completed sale'; END IF;
      IF data->>'status'='CANCELLED' AND EXISTS(SELECT 1 FROM public.finance_documents source WHERE source.organization_id=shop AND source.job_id=target
        AND source.kind='RECEIPT' AND NOT EXISTS(SELECT 1 FROM public.finance_documents r WHERE r.organization_id=shop AND r.reference_id=source.id AND r.kind='REVERSAL')
        AND (SELECT -COALESCE(sum(l.amount_paisa),0) FROM public.finance_journal_lines l JOIN public.finance_journals j ON j.id=l.journal_id
          JOIN public.finance_accounts a ON a.id=l.account_id WHERE j.document_id=source.id AND a.code='2100')
          >COALESCE((SELECT sum(a.amount_paisa) FROM public.finance_allocations a WHERE a.organization_id=shop AND a.payment_id=source.id AND a.event_id<>source.id),0)) THEN
        RAISE EXCEPTION 'Resolve this job advance before cancelling'; END IF;
      UPDATE public.finance_jobs SET title=btrim(data->>'title'),status=data->>'status',notes=COALESCE(data->>'notes',''),
        due_date=(data->>'dueDate')::DATE,version=version+1 WHERE id=target AND organization_id=shop
        AND version=expected_version AND status IN ('OPEN','READY') RETURNING to_jsonb(finance_jobs) INTO result;
    END IF;
  ELSIF record_kind='ACCOUNT' THEN
    PERFORM private.finance_actor(shop,'OWNER');
    IF record_id IS NOT NULL OR data->>'kind' NOT IN ('CASH','BANK','WALLET') THEN RAISE EXCEPTION 'Invalid new payment account'; END IF;
    INSERT INTO public.finance_accounts(id,organization_id,code,name,kind,payment,payment_kind)
      VALUES(target,shop,'P-'||target::TEXT,btrim(data->>'name'),'ASSET',true,data->>'kind') RETURNING to_jsonb(finance_accounts) INTO result;
  ELSE RAISE EXCEPTION 'Unknown record kind'; END IF;
  IF result IS NULL THEN RAISE EXCEPTION 'Record changed or is unavailable; reload before retrying'; END IF;
  INSERT INTO public.finance_audit(organization_id,actor_id,action,entity_id,details)
    VALUES(shop,actor,'SAVE_'||record_kind,target,data);
  RETURN result;
END;
$$;
CREATE FUNCTION public.finance_save_record(p_org UUID,p_kind TEXT,p_id UUID,p_version INTEGER,p_data JSONB)
RETURNS JSONB LANGUAGE sql SET search_path='' AS $$ SELECT private.finance_save_record(p_org,p_kind,p_id,p_version,p_data); $$;
REVOKE ALL ON FUNCTION private.finance_save_record(UUID,TEXT,UUID,INTEGER,JSONB),public.finance_save_record(UUID,TEXT,UUID,INTEGER,JSONB) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.finance_save_record(UUID,TEXT,UUID,INTEGER,JSONB),public.finance_save_record(UUID,TEXT,UUID,INTEGER,JSONB) TO authenticated;

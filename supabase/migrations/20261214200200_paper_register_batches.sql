SET LOCAL lock_timeout = '5s';

CREATE TABLE private.paper_register_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  account_id uuid NOT NULL,
  content_hash bytea NOT NULL,
  rows jsonb NOT NULL CHECK (jsonb_typeof(rows)='array'),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  posted integer NOT NULL DEFAULT 0 CHECK (posted BETWEEN 0 AND jsonb_array_length(rows)),
  UNIQUE (organization_id,account_id,content_hash),
  FOREIGN KEY (account_id,organization_id) REFERENCES public.payment_accounts(id,organization_id)
);
CREATE TABLE private.paper_register_receipts (
  batch_id uuid NOT NULL REFERENCES private.paper_register_batches(id) ON DELETE CASCADE,
  row_number integer NOT NULL CHECK (row_number>0),
  transaction_id uuid NOT NULL UNIQUE REFERENCES public.transactions(id),
  PRIMARY KEY(batch_id,row_number)
);
ALTER TABLE private.paper_register_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.paper_register_receipts ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION private.cashbook_manager_shop()
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE shop uuid:=private.selected_cashbook_shop();
BEGIN
  IF NOT coalesce(private.current_user_meets_mfa_requirement(),false)
      OR NOT coalesce(private.get_org_role(shop) IN ('OWNER','MANAGER'),false) THEN
    RAISE EXCEPTION 'An active verified owner or manager is required' USING ERRCODE='42501';
  END IF;
  RETURN shop;
END $$;
CREATE FUNCTION private.paper_register_progress(batch private.paper_register_batches)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT jsonb_build_object('id',batch.id,'total',jsonb_array_length(batch.rows),
    'posted',batch.posted,'accountId',batch.account_id,'organizationId',batch.organization_id)
$$;

CREATE FUNCTION private.prepare_paper_register(p_account uuid,p_rows jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE shop uuid:=private.cashbook_manager_shop(); batch private.paper_register_batches;
  business_today date; fingerprint bytea; line jsonb; n integer:=0;
BEGIN
  IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rows) NOT BETWEEN 1 AND 10000 THEN
    RAISE EXCEPTION 'Import between 1 and 10,000 rows at a time' USING ERRCODE='22023';
  END IF;
  SELECT sha256(convert_to(jsonb_agg(jsonb_build_array(value->>'date',value->>'type',value->>'amountPaisa',
    value->>'description') ORDER BY ordinality)::text,'UTF8')) INTO fingerprint FROM jsonb_array_elements(p_rows) WITH ORDINALITY;
  SELECT * INTO batch FROM private.paper_register_batches
    WHERE organization_id=shop AND account_id=p_account AND content_hash=fingerprint;
  IF FOUND THEN RETURN private.paper_register_progress(batch); END IF;
  SELECT (statement_timestamp() AT TIME ZONE coalesce(nullif(o.timezone,''),'Asia/Karachi'))::date
    INTO business_today FROM public.organizations o WHERE o.id=shop;
  IF NOT EXISTS (SELECT FROM public.payment_accounts a WHERE a.id=p_account AND a.organization_id=shop AND a.is_active) THEN
    RAISE EXCEPTION 'Choose an active account in this shop' USING ERRCODE='22023';
  END IF;
  FOR line IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
    n:=n+1;
    IF jsonb_typeof(line) IS DISTINCT FROM 'object' OR coalesce(line->>'date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
       OR coalesce(line->>'type','') NOT IN ('income','expense')
       OR coalesce(line->>'amountPaisa','') !~ '^[1-9][0-9]{0,15}$'
       OR length(btrim(coalesce(line->>'description',''))) NOT BETWEEN 1 AND 2000 THEN
      RAISE EXCEPTION 'Check date, type, amount and description on row %',n USING ERRCODE='22023';
    END IF;
    IF to_char((line->>'date')::date,'YYYY-MM-DD')<>line->>'date' OR (line->>'date')::date>business_today
       OR (line->>'amountPaisa')::bigint>9007199254740991 THEN
      RAISE EXCEPTION 'The date or amount is out of range on row %',n USING ERRCODE='22023';
    END IF;
    IF line->>'categoryId' IS NOT NULL AND NOT EXISTS (
      SELECT FROM public.categories c WHERE c.id=(line->>'categoryId')::uuid AND c.organization_id=shop
      AND c.is_active AND c.kind::text=line->>'type'
    ) THEN RAISE EXCEPTION 'The category is unavailable on row %',n USING ERRCODE='22023'; END IF;
  END LOOP;
  INSERT INTO private.paper_register_batches(organization_id,account_id,content_hash,rows,created_by)
    VALUES(shop,p_account,fingerprint,p_rows,auth.uid()) ON CONFLICT (organization_id,account_id,content_hash) DO NOTHING;
  SELECT * INTO STRICT batch FROM private.paper_register_batches
    WHERE organization_id=shop AND account_id=p_account AND content_hash=fingerprint;
  RETURN private.paper_register_progress(batch);
END $$;

CREATE FUNCTION private.commit_paper_register(p_batch uuid,p_expected integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE shop uuid:=private.cashbook_manager_shop(); actor uuid:=auth.uid(); actor_name text;
  batch private.paper_register_batches; row_number integer; line jsonb; last_row integer; receipt uuid;
BEGIN
  SELECT * INTO batch FROM private.paper_register_batches WHERE id=p_batch AND organization_id=shop FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Import batch is unavailable' USING ERRCODE='42501'; END IF;
  IF p_expected IS DISTINCT FROM batch.posted OR batch.posted=jsonb_array_length(batch.rows) THEN
    RETURN private.paper_register_progress(batch);
  END IF;
  PERFORM 1 FROM public.payment_accounts WHERE id=batch.account_id AND organization_id=shop AND is_active FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This import is paused because its account is inactive' USING ERRCODE='22023'; END IF;
  SELECT full_name INTO actor_name FROM public.profiles WHERE id=actor;
  last_row:=least(batch.posted+100,jsonb_array_length(batch.rows));
  FOR row_number IN batch.posted+1..last_row LOOP
    line:=batch.rows->(row_number-1);
    INSERT INTO public.transactions(organization_id,account_id,type,amount_paisa,category_id,business_date,
      device_entry_time,note,raw_text,idempotency_key,created_by,created_by_name,status)
    VALUES(shop,batch.account_id,(line->>'type')::public.transaction_type,(line->>'amountPaisa')::bigint,
      (line->>'categoryId')::uuid,(line->>'date')::date,batch.created_at,line->>'description',
      '[Paper Register] '||(line->>'description'),'paper-register:'||batch.id||':'||row_number,
      actor,coalesce(actor_name,'Account member'),'active') RETURNING id INTO receipt;
    INSERT INTO private.paper_register_receipts VALUES(batch.id,row_number,receipt);
  END LOOP;
  UPDATE private.paper_register_batches SET posted=last_row WHERE id=batch.id RETURNING * INTO batch;
  RETURN private.paper_register_progress(batch);
END $$;

CREATE FUNCTION public.prepare_paper_register(p_account uuid,p_rows jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT private.prepare_paper_register(p_account,p_rows)
$$;
CREATE FUNCTION public.commit_paper_register(p_batch uuid,p_expected integer)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT private.commit_paper_register(p_batch,p_expected)
$$;
REVOKE ALL ON FUNCTION private.cashbook_manager_shop(),private.paper_register_progress(private.paper_register_batches),
  private.prepare_paper_register(uuid,jsonb),private.commit_paper_register(uuid,integer),
  public.prepare_paper_register(uuid,jsonb),public.commit_paper_register(uuid,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.cashbook_manager_shop(),private.prepare_paper_register(uuid,jsonb),
  private.commit_paper_register(uuid,integer),public.prepare_paper_register(uuid,jsonb),
  public.commit_paper_register(uuid,integer) TO authenticated;

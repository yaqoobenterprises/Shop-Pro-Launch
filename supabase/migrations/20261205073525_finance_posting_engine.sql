CREATE FUNCTION private.finance_actor(shop UUID, required_role TEXT DEFAULT 'WRITE')
RETURNS UUID LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor UUID:=auth.uid(); member_role TEXT; session_id UUID;
BEGIN
  member_role:=private.get_org_role(shop);
  IF actor IS NULL OR member_role IS NULL OR NOT private.current_user_meets_mfa_requirement() THEN
    RAISE EXCEPTION 'Active shop membership and verified authentication required'; END IF;
  session_id:=NULLIF(auth.jwt()->>'session_id','')::UUID;
  IF NOT EXISTS(SELECT 1 FROM auth.sessions s JOIN auth.users u ON u.id=s.user_id
    WHERE s.id=session_id AND s.user_id=actor AND (s.not_after IS NULL OR s.not_after>now())
      AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<=now()) AND u.email_confirmed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Your session is expired or revoked'; END IF;
  IF member_role NOT IN ('OWNER','MANAGER','CASHIER') OR
    (required_role='FINANCE' AND member_role NOT IN ('OWNER','MANAGER')) OR
    (required_role='OWNER' AND (member_role<>'OWNER' OR auth.jwt()->>'aal' IS DISTINCT FROM 'aal2')) THEN
    RAISE EXCEPTION 'This action requires additional permission or owner MFA'; END IF;
  RETURN actor;
END;
$$;

CREATE FUNCTION private.finance_begin(shop UUID, operation UUID, kind TEXT, payload JSONB, required_role TEXT DEFAULT 'WRITE')
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor UUID; settings public.finance_settings; existing public.finance_operations; posting_date DATE;
  intent JSONB:=jsonb_build_object('kind',kind,'payload',payload);
BEGIN
  actor:=private.finance_actor(shop,required_role);
  IF operation IS NULL OR jsonb_typeof(payload) IS DISTINCT FROM 'object' OR octet_length(payload::TEXT)>262144 THEN RAISE EXCEPTION 'Invalid posting identity or oversized request'; END IF;
  PERFORM 1 FROM public.organizations WHERE id=shop FOR KEY SHARE;
  actor:=private.finance_actor(shop,required_role);
  SELECT * INTO settings FROM public.finance_settings WHERE organization_id=shop FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Finish accounting setup first'; END IF;
  SELECT * INTO existing FROM public.finance_operations WHERE organization_id=shop AND operation_id=operation;
  IF FOUND THEN
    IF existing.actor_id<>actor OR existing.payload IS DISTINCT FROM intent THEN RAISE EXCEPTION 'Posting key already belongs to a different intent'; END IF;
    IF existing.receipt IS NULL THEN RAISE EXCEPTION 'Posting receipt is not available'; END IF;
    RETURN existing.receipt;
  END IF;
  IF (kind='OPENING' AND settings.state<>'SETUP') OR (kind<>'OPENING' AND settings.state<>'ACTIVE') THEN
    RAISE EXCEPTION 'Accounting activation state does not allow this posting'; END IF;
  IF COALESCE(payload->>'businessDate','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RAISE EXCEPTION 'Use an explicit ISO business date'; END IF;
  posting_date:=(payload->>'businessDate')::DATE;
  IF posting_date IS NULL OR posting_date<settings.cutover_date OR posting_date>(now() AT TIME ZONE settings.timezone)::DATE THEN
    RAISE EXCEPTION 'Posting date must be between cutover and today'; END IF;
  IF kind='OPENING' AND posting_date<>settings.cutover_date THEN RAISE EXCEPTION 'Openings must use the cutover date'; END IF;
  IF kind<>'REOPEN' AND EXISTS(SELECT 1 FROM public.finance_periods WHERE organization_id=shop
    AND month_start=date_trunc('month',posting_date)::DATE AND closed) THEN RAISE EXCEPTION 'Accounting month is closed'; END IF;
  INSERT INTO public.finance_operations(organization_id,operation_id,actor_id,payload,payload_hash)
  VALUES(shop,operation,actor,intent,encode(sha256(convert_to(intent::TEXT,'UTF8')),'hex'));
  RETURN NULL;
END;
$$;

CREATE FUNCTION private.finance_document(shop UUID, operation UUID, kind TEXT, payload JSONB, party UUID DEFAULT NULL, total BIGINT DEFAULT 0)
RETURNS UUID LANGUAGE plpgsql SET search_path='' AS $$
DECLARE result UUID; sequence BIGINT; prefix_year INTEGER; settings public.finance_settings; deadline DATE;
BEGIN
  IF party IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.finance_parties WHERE organization_id=shop AND id=party AND active) THEN
    RAISE EXCEPTION 'Choose an active party from this shop'; END IF;
  deadline:=(payload->>'dueDate')::DATE;
  IF NOT (payload ? 'dueDate') AND kind IN ('SALE','PURCHASE','AGENCY','AGENCY_AP') THEN
    SELECT (payload->>'businessDate')::DATE+terms_days INTO deadline FROM public.finance_parties WHERE organization_id=shop AND id=party;
  END IF;
  IF kind NOT IN ('OPENING_AR','OPENING_AP') AND deadline<(payload->>'businessDate')::DATE THEN RAISE EXCEPTION 'Due date precedes the business date'; END IF;
  UPDATE public.finance_settings SET next_number=next_number+1 WHERE organization_id=shop RETURNING * INTO settings;
  sequence:=settings.next_number-1;
  prefix_year:=extract(year FROM (payload->>'businessDate')::DATE)::INTEGER;
  IF extract(month FROM (payload->>'businessDate')::DATE)<settings.fiscal_start_month THEN prefix_year:=prefix_year-1; END IF;
  INSERT INTO public.finance_documents(organization_id,operation_id,number,sequence_number,kind,business_date,document_date,due_date,
    party_id,job_id,reference_id,total_paisa,details,created_by)
  VALUES(shop,operation,'YE-'||prefix_year||'-'||lpad(sequence::TEXT,greatest(6,length(sequence::TEXT)),'0'),sequence,kind,(payload->>'businessDate')::DATE,
    COALESCE((payload->>'documentDate')::DATE,(payload->>'businessDate')::DATE),deadline,
    party,(payload->>'jobId')::UUID,(payload->>'referenceId')::UUID,total,payload,auth.uid()) RETURNING id INTO result;
  RETURN result;
END;
$$;

CREATE FUNCTION private.finance_line(document UUID, account UUID, amount BIGINT, party UUID DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SET search_path='' AS $$
DECLARE shop UUID; journal UUID; control_code TEXT;
BEGIN
  IF amount=0 THEN RETURN; END IF;
  SELECT organization_id INTO shop FROM public.finance_documents WHERE id=document;
  SELECT code INTO control_code FROM public.finance_accounts WHERE organization_id=shop AND id=account AND active;
  IF control_code IS NULL THEN RAISE EXCEPTION 'Account is not active in this shop'; END IF;
  IF control_code IN ('1100','1300','2000','2100','2200') AND party IS NULL THEN RAISE EXCEPTION 'Party required for a control account'; END IF;
  IF control_code IN ('1100','1300','2000','2100') AND NOT EXISTS(SELECT 1 FROM public.finance_parties p
    WHERE p.organization_id=shop AND p.id=party AND CASE WHEN control_code IN ('1100','2100') THEN p.customer ELSE p.supplier END) THEN
    RAISE EXCEPTION 'Party does not match this customer/supplier control account'; END IF;
  INSERT INTO public.finance_journals(organization_id,document_id) VALUES(shop,document)
    ON CONFLICT(organization_id,document_id) DO NOTHING;
  SELECT id INTO journal FROM public.finance_journals WHERE organization_id=shop AND document_id=document;
  INSERT INTO public.finance_journal_lines(organization_id,journal_id,account_id,party_id,amount_paisa)
    VALUES(shop,journal,account,party,amount);
END;
$$;
CREATE FUNCTION private.finance_code(document UUID, code TEXT, amount BIGINT, party UUID DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SET search_path='' AS $$
DECLARE account UUID;
BEGIN
  SELECT a.id INTO account FROM public.finance_accounts a JOIN public.finance_documents d ON d.organization_id=a.organization_id
    WHERE d.id=document AND a.code=finance_code.code;
  PERFORM private.finance_line(document,account,amount,party);
END;
$$;
CREATE FUNCTION private.finance_cash(document UUID, account UUID, amount BIGINT)
RETURNS VOID LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.finance_accounts a JOIN public.finance_documents d ON d.organization_id=a.organization_id
    WHERE d.id=document AND a.id=account AND a.payment AND a.active) THEN RAISE EXCEPTION 'Choose an active payment account'; END IF;
  PERFORM private.finance_line(document,account,amount);
END;
$$;

CREATE FUNCTION private.finance_stock(document UUID, item UUID, change NUMERIC, received_value BIGINT DEFAULT NULL)
RETURNS BIGINT LANGUAGE plpgsql SET search_path='' AS $$
DECLARE product public.finance_items; doc public.finance_documents; value_change BIGINT;
BEGIN
  SELECT * INTO doc FROM public.finance_documents WHERE id=document;
  SELECT * INTO product FROM public.finance_items WHERE organization_id=doc.organization_id AND id=item FOR UPDATE;
  IF NOT FOUND OR (NOT product.active AND doc.kind NOT IN ('SALE_RETURN','PURCHASE_RETURN')) OR product.kind NOT IN ('GOODS','PAPER') OR change=0 OR change<>round(change,6) THEN
    RAISE EXCEPTION 'Invalid stock item or quantity'; END IF;
  IF product.last_stock_date>doc.business_date THEN RAISE EXCEPTION 'A later stock movement exists; review the posting date'; END IF;
  IF product.quantity+change<0 THEN RAISE EXCEPTION 'Insufficient stock for %',product.name; END IF;
  IF change<0 THEN
    value_change:=CASE WHEN product.quantity+change=0 THEN -product.value_paisa
      ELSE -round(product.value_paisa::NUMERIC*(-change)/product.quantity)::BIGINT END;
  ELSE
    IF received_value IS NULL OR received_value<0 THEN RAISE EXCEPTION 'Received stock needs a verified cost'; END IF;
    value_change:=received_value;
  END IF;
  UPDATE public.finance_items SET quantity=quantity+change,value_paisa=value_paisa+value_change,
    last_stock_date=doc.business_date,version=version+1 WHERE id=item AND organization_id=doc.organization_id;
  INSERT INTO public.finance_stock_movements(organization_id,document_id,item_id,business_date,quantity,value_paisa,reason)
    VALUES(doc.organization_id,document,item,doc.business_date,change,value_change,doc.kind);
  RETURN value_change;
END;
$$;

CREATE FUNCTION private.finance_finish(document UUID)
RETURNS JSONB LANGUAGE plpgsql SET search_path='' AS $$
DECLARE doc public.finance_documents; imbalance NUMERIC; result_receipt JSONB;
BEGIN
  SELECT * INTO doc FROM public.finance_documents WHERE id=document;
  SELECT COALESCE(sum(l.amount_paisa),0) INTO imbalance FROM public.finance_journal_lines l
    JOIN public.finance_journals j ON j.id=l.journal_id WHERE j.document_id=document;
  IF imbalance<>0 THEN RAISE EXCEPTION 'Journal does not balance'; END IF;
  result_receipt:=jsonb_build_object('id',doc.id,'organizationId',doc.organization_id,'operationId',doc.operation_id,
    'number',doc.number,'kind',doc.kind,'businessDate',doc.business_date,'totalMinor',doc.total_paisa::TEXT,'postedAt',doc.created_at);
  UPDATE public.finance_operations SET receipt=result_receipt
    WHERE organization_id=doc.organization_id AND operation_id=doc.operation_id;
  INSERT INTO public.finance_audit(organization_id,actor_id,action,entity_id,details)
    VALUES(doc.organization_id,doc.created_by,'POST_'||doc.kind,doc.id,result_receipt);
  RETURN result_receipt;
END;
$$;

CREATE FUNCTION private.finance_balanced_journal()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF (SELECT COALESCE(sum(amount_paisa),0) FROM public.finance_journal_lines WHERE journal_id=NEW.id)<>0 THEN
    RAISE EXCEPTION 'Unbalanced journal at transaction boundary'; END IF;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER finance_journal_balanced AFTER INSERT ON public.finance_journals
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.finance_balanced_journal();

REVOKE ALL ON FUNCTION private.finance_actor(UUID,TEXT),private.finance_begin(UUID,UUID,TEXT,JSONB,TEXT),
  private.finance_document(UUID,UUID,TEXT,JSONB,UUID,BIGINT),private.finance_line(UUID,UUID,BIGINT,UUID),
  private.finance_code(UUID,TEXT,BIGINT,UUID),private.finance_cash(UUID,UUID,BIGINT),
  private.finance_stock(UUID,UUID,NUMERIC,BIGINT),private.finance_finish(UUID),private.finance_balanced_journal()
  FROM PUBLIC,anon,authenticated,service_role;

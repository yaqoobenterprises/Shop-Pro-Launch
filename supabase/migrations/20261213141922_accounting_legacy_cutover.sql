-- Explicit atomic migration cutover. Installing this migration alone does not fence any shop.
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
ALTER TABLE public.organizations ADD COLUMN accounting_cutover_book uuid REFERENCES public.accounting_books(id);
CREATE TABLE private.accounting_legacy_cutovers (
 organization_id uuid PRIMARY KEY REFERENCES public.organizations(id), book_id uuid NOT NULL UNIQUE REFERENCES public.accounting_books(id),
 operation uuid NOT NULL, actor uuid NOT NULL REFERENCES auth.users(id), source_hash text NOT NULL,
 source_counts jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE private.accounting_legacy_cutovers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.accounting_legacy_cutovers FROM PUBLIC,anon,authenticated;
CREATE TRIGGER accounting_legacy_cutover_immutable BEFORE UPDATE OR DELETE ON private.accounting_legacy_cutovers FOR EACH ROW EXECUTE FUNCTION private.accounting_immutable();

CREATE FUNCTION private.accounting_legacy_org_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF TG_OP='DELETE' THEN
  IF OLD.accounting_cutover_book IS NOT NULL THEN RAISE EXCEPTION 'The migrated legacy organization is read-only'; END IF;
  RETURN OLD;
 END IF;
 IF NEW.accounting_cutover_book IS DISTINCT FROM OLD.accounting_cutover_book AND (OLD.accounting_cutover_book IS NOT NULL OR NOT EXISTS(SELECT 1 FROM private.accounting_legacy_cutovers c WHERE c.organization_id=NEW.id AND c.book_id=NEW.accounting_cutover_book)) THEN
  RAISE EXCEPTION 'Only a verified accounting migration can establish the legacy cutover';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER aaa_accounting_legacy_org_guard BEFORE UPDATE OR DELETE ON public.organizations FOR EACH ROW EXECUTE FUNCTION private.accounting_legacy_org_guard();

CREATE FUNCTION private.accounting_legacy_write_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE org uuid; fenced uuid; before_org uuid; after_org uuid;
BEGIN
 IF TG_OP<>'INSERT' THEN before_org:=(to_jsonb(OLD)->>'organization_id')::uuid; END IF;
 IF TG_OP<>'DELETE' THEN after_org:=(to_jsonb(NEW)->>'organization_id')::uuid; END IF;
 FOR org IN SELECT DISTINCT value FROM unnest(ARRAY[before_org,after_org]) value WHERE value IS NOT NULL ORDER BY value LOOP
  -- Held until transaction end: cutover waits for old writes, and old writes wait for cutover.
  -- Updating this same row at cutover also causes stale repeatable-read writers to abort.
  SELECT accounting_cutover_book INTO fenced FROM public.organizations WHERE id=org FOR SHARE;
  IF fenced IS NOT NULL THEN RAISE EXCEPTION 'This legacy ledger is read-only after accounting migration. Open the new accounting book.' USING ERRCODE='55000'; END IF;
 END LOOP;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
DO $$ DECLARE tab text; BEGIN
 FOREACH tab IN ARRAY ARRAY['transactions','payment_accounts','account_transfers','account_ledger_entries','transaction_drafts','categories','category_aliases','sales','sale_items','expenses','expense_categories','account_transactions','daily_closings','products','services','service_components','stock_movements','customers','inventory_items','inventory_components','inventory_parties','inventory_documents','inventory_lines','inventory_movements','inventory_payments','inventory_document_reversals','party_documents','party_payments','party_allocations','party_operations'] LOOP
  IF to_regclass('public.'||tab) IS NOT NULL THEN
   EXECUTE format('CREATE TRIGGER aaa_accounting_legacy_write_fence BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.accounting_legacy_write_guard()',tab);
  END IF;
 END LOOP;
END $$;

CREATE FUNCTION private.accounting_source_rows(tab text,org uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF tab NOT IN ('transactions','account_transfers','account_ledger_entries','payment_accounts','categories') THEN RAISE EXCEPTION 'Unsupported source table'; END IF;
 EXECUTE format('SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.id),''[]''::jsonb) FROM public.%I t WHERE t.organization_id=$1',tab) INTO result USING org;
 RETURN result;
END $$;
CREATE FUNCTION private.accounting_sorted_rows(items jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT COALESCE(jsonb_agg(value ORDER BY value->>'id'),'[]'::jsonb) FROM jsonb_array_elements(items);
$$;
CREATE FUNCTION private.accounting_verify_legacy(org uuid,data jsonb,source jsonb) RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
DECLARE key text; tab text; count bigint; row jsonb; journal jsonb; mapped text; amount bigint; from_id text; to_id text; actual numeric;
BEGIN
 FOREACH key IN ARRAY ARRAY['transactions','transfers','movements','paymentAccounts','categories'] LOOP
  IF jsonb_typeof(source->key) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'A complete authoritative snapshot is required: %',key; END IF;
  tab:=CASE key WHEN 'transfers' THEN 'account_transfers' WHEN 'movements' THEN 'account_ledger_entries' WHEN 'paymentAccounts' THEN 'payment_accounts' ELSE key END;
  IF private.accounting_source_rows(tab,org)<>private.accounting_sorted_rows(source->key) THEN RAISE EXCEPTION 'Legacy source changed or snapshot is incomplete: %. Capture and review a fresh source before migration.',key USING ERRCODE='40001'; END IF;
 END LOOP;
 -- These records need a separate reviewed migration; silently leaving financial books behind is forbidden.
 FOREACH tab IN ARRAY ARRAY['transaction_drafts','sales','sale_items','expenses','account_transactions','daily_closings','stock_movements','inventory_documents','inventory_lines','inventory_movements','inventory_payments','inventory_document_reversals','party_documents','party_payments','party_allocations'] LOOP
  IF to_regclass('public.'||tab) IS NOT NULL THEN
   EXECUTE format('SELECT count(*) FROM public.%I WHERE organization_id=$1',tab) INTO count USING org;
   IF count>0 THEN RAISE EXCEPTION 'Additional legacy financial records require migration review: %',tab; END IF;
  END IF;
 END LOOP;
 SELECT count(*) INTO count FROM jsonb_array_elements(source->'transactions') t WHERE t->>'status'='active';
 SELECT count+count(*) INTO count FROM jsonb_array_elements(source->'transfers') t WHERE lower(t->>'status')='active';
 IF jsonb_array_length(data->'journals')<>count THEN RAISE EXCEPTION 'Migration must contain exactly the active source transactions and transfers'; END IF;
 FOR row IN SELECT * FROM jsonb_array_elements(source->'paymentAccounts') LOOP
  IF (row->>'opening_balance')::numeric<>0 THEN RAISE EXCEPTION 'Nonzero legacy openings require a separately reviewed migration'; END IF;
  SELECT COALESCE(sum((m->>'amount_paisa')::numeric),0) INTO actual FROM jsonb_array_elements(source->'movements') m WHERE m->>'account_id'=row->>'id';
  IF actual<>(row->>'balance_paisa')::numeric THEN RAISE EXCEPTION 'Legacy source movements do not reconcile to the payment account balance'; END IF;
  SELECT count(*) INTO count FROM jsonb_array_elements(data->'accounts') a WHERE a->>'legacyAccountId'=row->>'id' AND (a->>'cash')::boolean;
  IF count<>1 THEN RAISE EXCEPTION 'Each legacy payment account requires one cash account mapping'; END IF;
  SELECT a->>'id' INTO mapped FROM jsonb_array_elements(data->'accounts') a WHERE a->>'legacyAccountId'=row->>'id';
  SELECT COALESCE(sum((l->>'debit')::numeric-(l->>'credit')::numeric),0) INTO actual FROM jsonb_array_elements(data->'journals') j CROSS JOIN LATERAL jsonb_array_elements(j->'lines') l WHERE l->>'accountId'=mapped AND j->>'status'='posted';
  IF actual<>(row->>'balance_paisa')::numeric THEN RAISE EXCEPTION 'Migrated cash balance disagrees with the authoritative legacy account'; END IF;
 END LOOP;
 FOR row IN SELECT * FROM jsonb_array_elements(source->'transactions') WHERE value->>'status'='active' LOOP
  IF row->>'type' NOT IN ('income','expense','capital_in','capital_out') OR NOT COALESCE((row->>'account_posted')::boolean,false) THEN RAISE EXCEPTION 'Unsupported or unposted source transaction requires review'; END IF;
  SELECT value INTO journal FROM jsonb_array_elements(data->'journals') WHERE value->>'sourceId'=row->>'id';
  SELECT a->>'id' INTO mapped FROM jsonb_array_elements(data->'accounts') a WHERE a->>'legacyAccountId'=row->>'account_id';
  amount:=(row->>'amount_paisa')::bigint;
  IF journal IS NULL OR journal->>'id'<>'legacy-transaction-'||(row->>'id') OR journal->>'status'<>'posted' OR journal->>'date'<>row->>'business_date' OR jsonb_array_length(journal->'lines')<>2 OR (SELECT count(*) FROM jsonb_array_elements(journal->'lines') l WHERE l->>'accountId'=mapped AND (l->>'debit')::numeric=CASE WHEN row->>'type' IN ('income','capital_in') THEN amount ELSE 0 END AND (l->>'credit')::numeric=CASE WHEN row->>'type' IN ('expense','capital_out') THEN amount ELSE 0 END)<>1 THEN RAISE EXCEPTION 'Migrated journal does not preserve its original transaction amount, date and payment account'; END IF;
 END LOOP;
 FOR row IN SELECT * FROM jsonb_array_elements(source->'transfers') WHERE lower(value->>'status')='active' LOOP
  SELECT value INTO journal FROM jsonb_array_elements(data->'journals') WHERE value->>'sourceId'='transfer:'||(row->>'id');
  SELECT a->>'id' INTO from_id FROM jsonb_array_elements(data->'accounts') a WHERE a->>'legacyAccountId'=row->>'from_account_id';
  SELECT a->>'id' INTO to_id FROM jsonb_array_elements(data->'accounts') a WHERE a->>'legacyAccountId'=row->>'to_account_id';
  amount:=((row->>'amount')::numeric*100)::bigint;
  IF journal IS NULL OR NOT COALESCE((row->>'account_posted')::boolean,false) OR journal->>'id'<>'legacy-transfer-'||(row->>'id') OR journal->>'status'<>'posted' OR journal->>'date'<>row->>'date' OR jsonb_array_length(journal->'lines')<>2 OR (SELECT count(*) FROM jsonb_array_elements(journal->'lines') l WHERE (l->>'accountId'=from_id AND (l->>'credit')::numeric=amount AND (l->>'debit')::numeric=0) OR (l->>'accountId'=to_id AND (l->>'debit')::numeric=amount AND (l->>'credit')::numeric=0))<>2 THEN RAISE EXCEPTION 'Migrated journal does not preserve its original transfer'; END IF;
 END LOOP;
END $$;

CREATE FUNCTION private.accounting_migrate_legacy(p_book_id uuid,p_operation uuid,p_expected_revision bigint,p_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=private.accounting_actor(); source jsonb; archive jsonb; row jsonb; org uuid; fenced uuid; saved private.accounting_legacy_cutovers; result jsonb; n integer:=0;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.accounting_books WHERE id=p_book_id AND owner_id=actor) THEN RAISE EXCEPTION 'Book owner access required' USING ERRCODE='42501'; END IF;
 FOR archive IN SELECT * FROM jsonb_array_elements(COALESCE(p_data->'importArchives','[]')) LOOP
  FOR row IN SELECT * FROM jsonb_array_elements(archive->'rows') WHERE value->>'kind'='authoritative-supplement' LOOP source:=(row->>'json')::jsonb; n:=n+1; END LOOP;
 END LOOP;
 IF n<>1 OR source->>'organizationId' IS NULL THEN RAISE EXCEPTION 'Exactly one archived authoritative source supplement is required'; END IF;
 org:=(source->>'organizationId')::uuid;
 IF NOT EXISTS(SELECT 1 FROM public.organization_members m WHERE m.organization_id=org AND m.user_id=actor AND m.is_active AND m.role::text='OWNER') THEN RAISE EXCEPTION 'Active legacy organization owner access required' USING ERRCODE='42501'; END IF;
 SELECT accounting_cutover_book INTO fenced FROM public.organizations WHERE id=org FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Legacy organization was not found'; END IF;
 SELECT * INTO saved FROM private.accounting_legacy_cutovers WHERE organization_id=org;
 IF FOUND THEN
  IF saved.book_id<>p_book_id OR saved.operation<>p_operation THEN RAISE EXCEPTION 'This legacy organization has already migrated to another accounting operation'; END IF;
  RETURN private.accounting_write(p_book_id,p_operation,p_expected_revision,'IMPORT',p_data);
 END IF;
 IF fenced IS NOT NULL THEN RAISE EXCEPTION 'Legacy source already has a cutover marker'; END IF;
 IF EXISTS(SELECT 1 FROM public.accounting_journals WHERE book_id=p_book_id) OR EXISTS(SELECT 1 FROM public.accounting_parties WHERE book_id=p_book_id) OR EXISTS(SELECT 1 FROM public.accounting_documents WHERE book_id=p_book_id) OR EXISTS(SELECT 1 FROM public.accounting_allocations WHERE book_id=p_book_id) OR EXISTS(SELECT 1 FROM public.accounting_reconciliations WHERE book_id=p_book_id) OR EXISTS(SELECT 1 FROM public.accounting_import_archives WHERE book_id=p_book_id) THEN RAISE EXCEPTION 'Legacy migration requires an empty accounting book'; END IF;
 PERFORM private.accounting_verify_legacy(org,p_data,source);
 UPDATE public.accounting_books b SET name=left(btrim(o.name),120) FROM public.organizations o WHERE b.id=p_book_id AND b.name='My business' AND o.id=org AND length(btrim(o.name))>0;
 result:=private.accounting_write(p_book_id,p_operation,p_expected_revision,'IMPORT',p_data);
 INSERT INTO private.accounting_legacy_cutovers(organization_id,book_id,operation,actor,source_hash,source_counts) VALUES(org,p_book_id,p_operation,actor,p_data->'importArchives'->0->>'fileHash',jsonb_build_object('transactions',jsonb_array_length(source->'transactions'),'transfers',jsonb_array_length(source->'transfers'),'movements',jsonb_array_length(source->'movements')));
 UPDATE public.organizations SET accounting_cutover_book=p_book_id WHERE id=org;
 INSERT INTO public.accounting_audit(book_id,actor,action,operation,detail) VALUES(p_book_id,actor,'LEGACY_CUTOVER',p_operation,jsonb_build_object('organizationId',org,'revision',result->'revision'));
 RETURN result;
END $$;
CREATE FUNCTION public.accounting_migrate_legacy(p_book_id uuid,p_operation uuid,p_expected_revision bigint,p_data jsonb) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT private.accounting_migrate_legacy(p_book_id,p_operation,p_expected_revision,p_data); $$;
REVOKE ALL ON FUNCTION public.accounting_migrate_legacy(uuid,uuid,bigint,jsonb),private.accounting_migrate_legacy(uuid,uuid,bigint,jsonb),private.accounting_legacy_org_guard(),private.accounting_legacy_write_guard(),private.accounting_source_rows(text,uuid),private.accounting_sorted_rows(jsonb),private.accounting_verify_legacy(uuid,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.accounting_migrate_legacy(uuid,uuid,bigint,jsonb),private.accounting_migrate_legacy(uuid,uuid,bigint,jsonb) TO authenticated;

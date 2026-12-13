-- Preserve drafts as unposted evidence. This migration changes functions only, never source rows.
CREATE FUNCTION private.accounting_source_drafts(book uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 WITH supplements AS (
  SELECT (r.value->>'json')::jsonb source FROM public.accounting_import_archives a CROSS JOIN LATERAL jsonb_array_elements(a.rows) r
  WHERE a.book_id=book AND r.value->>'kind'='authoritative-supplement'
 ), drafts AS (
  SELECT s.source,d.value draft FROM supplements s CROSS JOIN LATERAL jsonb_array_elements(COALESCE(s.source->'drafts','[]')) d
 ), evidence AS (
  SELECT d.draft,l.* FROM drafts d CROSS JOIN LATERAL (
   SELECT count(*) linked_count,min(t.value->>'id') linked_id,min(lower(t.value->>'status')) linked_status,
    bool_and((t.value->'amount_paisa') IS NOT DISTINCT FROM (d.draft->'amount_paisa') AND (t.value->'type') IS NOT DISTINCT FROM (d.draft->'type') AND (t.value->'business_date') IS NOT DISTINCT FROM (d.draft->'business_date') AND (t.value->'category_id') IS NOT DISTINCT FROM (d.draft->'category_id') AND (t.value->'adjustment_dir') IS NOT DISTINCT FROM (d.draft->'adjustment_dir')) financial_match
   FROM jsonb_array_elements(COALESCE(d.source->'transactions','[]')) t
   WHERE (t.value->>'id'=d.draft->>'id' OR t.value->>'idempotency_key'=d.draft->>'idempotency_key') AND (t.value->'organization_id') IS NOT DISTINCT FROM (d.draft->'organization_id')
  ) l
 ), classified AS (
  SELECT *,CASE WHEN linked_count=1 AND financial_match AND linked_status IN ('active','voided') THEN 'linked-'||CASE linked_status WHEN 'active' THEN 'active' ELSE 'voided' END ELSE 'unposted-review' END status FROM evidence
 )
 SELECT COALESCE(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',draft->>'id','date',draft->>'business_date','type',draft->>'type','amount',draft->'amount_paisa','description',COALESCE(NULLIF(draft->>'raw_text',''),draft->>'note','Legacy source draft'),'createdAt',draft->>'created_at','status',status,'pendingReview',status='unposted-review','linkedSourceId',CASE WHEN linked_count=1 THEN linked_id END)) ORDER BY draft->>'business_date',draft->>'id'),'[]'::jsonb) FROM classified;
$$;
REVOKE ALL ON FUNCTION private.accounting_source_drafts(uuid) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION private.accounting_source_rows(tab text,org uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF tab NOT IN ('transactions','account_transfers','account_ledger_entries','payment_accounts','categories','transaction_drafts') THEN RAISE EXCEPTION 'Unsupported source table'; END IF;
 EXECUTE format('SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.id),''[]''::jsonb) FROM public.%I t WHERE t.organization_id=$1',tab) INTO result USING org;
 RETURN result;
END $$;

CREATE OR REPLACE FUNCTION private.accounting_verify_legacy(org uuid,data jsonb,source jsonb) RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
DECLARE key text; tab text; count bigint; row jsonb; journal jsonb; mapped text; amount bigint; from_id text; to_id text; actual numeric;
BEGIN
 source:=source||jsonb_build_object('drafts',COALESCE(source->'drafts','[]'));
 FOREACH key IN ARRAY ARRAY['transactions','transfers','movements','paymentAccounts','categories','drafts'] LOOP
  IF jsonb_typeof(source->key) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'A complete authoritative snapshot is required: %',key; END IF;
  tab:=CASE key WHEN 'transfers' THEN 'account_transfers' WHEN 'movements' THEN 'account_ledger_entries' WHEN 'paymentAccounts' THEN 'payment_accounts' WHEN 'drafts' THEN 'transaction_drafts' ELSE key END;
  IF private.accounting_source_rows(tab,org)<>private.accounting_sorted_rows(source->key) THEN RAISE EXCEPTION 'Legacy source changed or snapshot is incomplete: %. Capture and review a fresh source before migration.',key USING ERRCODE='40001'; END IF;
 END LOOP;
 -- These records need a separate reviewed migration; silently leaving financial books behind is forbidden.
 FOREACH tab IN ARRAY ARRAY['sales','sale_items','expenses','account_transactions','daily_closings','stock_movements','inventory_documents','inventory_lines','inventory_movements','inventory_payments','inventory_document_reversals','party_documents','party_payments','party_allocations'] LOOP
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

CREATE OR REPLACE FUNCTION private.accounting_migrate_legacy(p_book_id uuid,p_operation uuid,p_expected_revision bigint,p_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=private.accounting_actor(); source jsonb; archive jsonb; row jsonb; org uuid; fenced uuid; saved private.accounting_legacy_cutovers; result jsonb; drafts jsonb; n integer:=0;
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
 drafts:=private.accounting_source_drafts(p_book_id);
 INSERT INTO private.accounting_legacy_cutovers(organization_id,book_id,operation,actor,source_hash,source_counts) VALUES(org,p_book_id,p_operation,actor,p_data->'importArchives'->0->>'fileHash',jsonb_build_object('transactions',jsonb_array_length(source->'transactions'),'transfers',jsonb_array_length(source->'transfers'),'movements',jsonb_array_length(source->'movements'),'drafts',jsonb_array_length(drafts)));
 UPDATE public.organizations SET accounting_cutover_book=p_book_id WHERE id=org;
 INSERT INTO public.accounting_audit(book_id,actor,action,operation,detail) VALUES(p_book_id,actor,'LEGACY_CUTOVER',p_operation,jsonb_build_object('organizationId',org,'revision',result->'revision','operator','Authenticated owner via application RPC','sourceDraftCount',jsonb_array_length(drafts),'unpostedDraftCount',(SELECT count(*) FROM jsonb_array_elements(drafts) d WHERE d->>'status'='unposted-review'),'linkedVoidedDraftCount',(SELECT count(*) FROM jsonb_array_elements(drafts) d WHERE d->>'status'='linked-voided')));
 RETURN result;
END $$;

CREATE OR REPLACE FUNCTION private.accounting_read(p_book_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF NOT private.accounting_owner(p_book_id) THEN RAISE EXCEPTION 'Book owner access required' USING ERRCODE='42501'; END IF;
 SELECT private.accounting_metadata(p_book_id)||jsonb_build_object(
  'accounts',COALESCE((SELECT jsonb_agg(private.accounting_account_json(a) ORDER BY code) FROM public.accounting_accounts a WHERE book_id=p_book_id),'[]'),
  'parties',COALESCE((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',id,'code',code,'name',name,'kind',kind,'email',email,'phone',phone)) ORDER BY code) FROM public.accounting_parties WHERE book_id=p_book_id),'[]'),
  'journals',COALESCE((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',j.id,'date',j.business_date,'reference',j.reference,'memo',j.memo,'status',j.status,'createdAt',j.created_at,'sourceId',j.source_id,'reversalOf',j.reversal_of,'lines',COALESCE((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',l.id,'accountId',l.account_id,'debit',l.debit,'credit',l.credit,'partyId',l.party_id,'documentId',l.document_id,'description',l.description)) ORDER BY l.position) FROM public.accounting_lines l WHERE l.book_id=j.book_id AND l.journal_id=j.id),'[]'))) ORDER BY j.business_date,j.created_at,j.id) FROM public.accounting_journals j WHERE j.book_id=p_book_id),'[]'),
  'documents',COALESCE((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',id,'partyId',party_id,'kind',kind,'date',business_date,'dueDate',due_date,'reference',reference,'total',total,'journalId',journal_id,'status',status,'voidedDate',voided_date)) ORDER BY business_date,id) FROM public.accounting_documents WHERE book_id=p_book_id),'[]'),
  'allocations',COALESCE((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',id,'documentId',document_id,'paymentId',payment_id,'amount',amount,'date',business_date,'voidedDate',voided_date,'voidReason',void_reason)) ORDER BY business_date,id) FROM public.accounting_allocations WHERE book_id=p_book_id),'[]'),
  'importArchives',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'fileHash',file_hash,'fileName',file_name,'importedAt',imported_at,'rows',rows) ORDER BY imported_at,id) FROM public.accounting_import_archives WHERE book_id=p_book_id),'[]'),
  'sourceDrafts',private.accounting_source_drafts(p_book_id),
  'lockDate',(SELECT locked_through FROM public.accounting_books WHERE id=p_book_id),
  'auditEvents',COALESCE((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',id::text,'date',created_at,'action',action,'revision',detail->'revision','operation',operation)) ORDER BY id) FROM public.accounting_audit WHERE book_id=p_book_id),'[]'),
  'reconciliations',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',r.id,'accountId',r.account_id,'fromDate',r.from_date,'toDate',r.to_date,'statementOpening',r.statement_opening,'statementClosing',r.statement_closing,'clearedMovement',r.cleared_movement,'createdAt',r.created_at,'lineIds',COALESCE((SELECT jsonb_agg(line_id ORDER BY line_id) FROM public.accounting_reconciliation_lines WHERE book_id=r.book_id AND reconciliation_id=r.id),'[]')) ORDER BY r.to_date,r.id) FROM public.accounting_reconciliations r WHERE r.book_id=p_book_id),'[]'),
  'counts',jsonb_build_object('journals',(SELECT count(*) FROM public.accounting_journals WHERE book_id=p_book_id),'lines',(SELECT count(*) FROM public.accounting_lines WHERE book_id=p_book_id),'documents',(SELECT count(*) FROM public.accounting_documents WHERE book_id=p_book_id),'archiveRows',(SELECT COALESCE(sum(jsonb_array_length(rows)),0) FROM public.accounting_import_archives WHERE book_id=p_book_id))
 ) INTO result;
 RETURN result;
END $$;

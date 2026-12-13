-- Authenticated single-owner accounting RPCs. Requires accounting_foundation.
CREATE FUNCTION private.accounting_metadata(book uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT jsonb_build_object('bookId',id,'revision',revision,'name',name,'currency',currency,'fiscalStartMonth',fiscal_start_month,'lockedThrough',locked_through) FROM public.accounting_books WHERE id=book;
$$;
CREATE FUNCTION private.accounting_reconcile(p_book_id uuid,p_data jsonb,restoring boolean DEFAULT false) RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
DECLARE b public.accounting_books; prior public.accounting_reconciliations; actor uuid:=private.accounting_actor(); opening bigint; closing bigint; movement numeric; n integer;
BEGIN
 SELECT * INTO b FROM public.accounting_books WHERE id=p_book_id;
  IF NOT EXISTS(SELECT 1 FROM public.accounting_accounts WHERE book_id=p_book_id AND id=p_data->>'accountId' AND posting AND (active OR restoring) AND cash) THEN RAISE EXCEPTION 'Choose an active cash or bank account'; END IF;
  IF private.accounting_date(p_data->>'fromDate')>private.accounting_date(p_data->>'toDate') THEN RAISE EXCEPTION 'Invalid statement date range'; END IF;
  IF b.locked_through IS NOT NULL AND private.accounting_date(p_data->>'toDate')<=b.locked_through THEN RAISE EXCEPTION 'The reconciliation period is locked'; END IF;
  opening:=private.accounting_signed_amount(p_data->>'statementOpening'); closing:=private.accounting_signed_amount(p_data->>'statementClosing');
  IF jsonb_typeof(p_data->'lineIds')<>'array' THEN RAISE EXCEPTION 'Provide cleared line IDs'; END IF;
  SELECT * INTO prior FROM public.accounting_reconciliations WHERE book_id=p_book_id AND account_id=p_data->>'accountId' ORDER BY to_date DESC LIMIT 1;
  IF FOUND AND (private.accounting_date(p_data->>'fromDate')<>prior.to_date+1 OR opening<>prior.statement_closing) THEN RAISE EXCEPTION 'Statement must continue the last reconciliation with its closing balance'; END IF;
  IF prior.id IS NULL AND opening::numeric<>(SELECT COALESCE(sum(l.debit::numeric-l.credit),0) FROM public.accounting_lines l JOIN public.accounting_journals j ON j.book_id=l.book_id AND j.id=l.journal_id WHERE l.book_id=p_book_id AND l.account_id=p_data->>'accountId' AND j.status='posted' AND j.business_date<private.accounting_date(p_data->>'fromDate')) THEN RAISE EXCEPTION 'First statement opening must match the recorded pre-period book balance'; END IF;
  SELECT count(*),COALESCE(sum(l.debit::numeric-l.credit),0) INTO n,movement FROM public.accounting_lines l JOIN public.accounting_journals j ON j.book_id=l.book_id AND j.id=l.journal_id WHERE l.book_id=p_book_id AND l.account_id=p_data->>'accountId' AND j.status='posted' AND j.business_date BETWEEN private.accounting_date(p_data->>'fromDate') AND private.accounting_date(p_data->>'toDate') AND l.id IN (SELECT jsonb_array_elements_text(p_data->'lineIds')) AND NOT EXISTS(SELECT 1 FROM public.accounting_reconciliation_lines r WHERE r.book_id=l.book_id AND r.line_id=l.id);
  IF n<>jsonb_array_length(p_data->'lineIds') THEN RAISE EXCEPTION 'Cleared lines include duplicates, foreign, future, void or already reconciled entries'; END IF;
  IF opening::numeric+movement<>closing::numeric OR abs(movement)>9007199254740991 THEN RAISE EXCEPTION 'Statement difference must be zero before reconciliation'; END IF;
  INSERT INTO public.accounting_reconciliations(book_id,id,account_id,from_date,to_date,statement_opening,statement_closing,cleared_movement,created_at,created_by) VALUES(p_book_id,p_data->>'id',p_data->>'accountId',private.accounting_date(p_data->>'fromDate'),private.accounting_date(p_data->>'toDate'),opening,closing,movement::bigint,CASE WHEN restoring THEN COALESCE((p_data->>'createdAt')::timestamptz,now()) ELSE now() END,actor);
  INSERT INTO public.accounting_reconciliation_lines(book_id,reconciliation_id,line_id) SELECT p_book_id,p_data->>'id',jsonb_array_elements_text(p_data->'lineIds');
END $$;

CREATE FUNCTION private.accounting_bootstrap(p_name text,p_currency text,p_fiscal_start_month integer,p_accounts jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=private.accounting_actor(); book uuid;
BEGIN
 INSERT INTO public.accounting_books(owner_id,name,currency,fiscal_start_month) VALUES(actor,p_name,p_currency,p_fiscal_start_month) ON CONFLICT(owner_id) DO NOTHING RETURNING id INTO book;
 IF book IS NOT NULL THEN
  PERFORM private.accounting_put_accounts(book,p_accounts,true);
  INSERT INTO public.accounting_audit(book_id,actor,action,detail) VALUES(book,actor,'BOOTSTRAP',jsonb_build_object('name',p_name));
 ELSE SELECT id INTO book FROM public.accounting_books WHERE owner_id=actor; END IF;
 RETURN private.accounting_metadata(book);
END $$;

CREATE FUNCTION private.accounting_read(p_book_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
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
  'lockDate',(SELECT locked_through FROM public.accounting_books WHERE id=p_book_id),
  'auditEvents',COALESCE((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',id::text,'date',created_at,'action',action,'revision',detail->'revision','operation',operation)) ORDER BY id) FROM public.accounting_audit WHERE book_id=p_book_id),'[]'),
  'reconciliations',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',r.id,'accountId',r.account_id,'fromDate',r.from_date,'toDate',r.to_date,'statementOpening',r.statement_opening,'statementClosing',r.statement_closing,'clearedMovement',r.cleared_movement,'createdAt',r.created_at,'lineIds',COALESCE((SELECT jsonb_agg(line_id ORDER BY line_id) FROM public.accounting_reconciliation_lines WHERE book_id=r.book_id AND reconciliation_id=r.id),'[]')) ORDER BY r.to_date,r.id) FROM public.accounting_reconciliations r WHERE r.book_id=p_book_id),'[]'),
  'counts',jsonb_build_object('journals',(SELECT count(*) FROM public.accounting_journals WHERE book_id=p_book_id),'lines',(SELECT count(*) FROM public.accounting_lines WHERE book_id=p_book_id),'documents',(SELECT count(*) FROM public.accounting_documents WHERE book_id=p_book_id),'archiveRows',(SELECT COALESCE(sum(jsonb_array_length(rows)),0) FROM public.accounting_import_archives WHERE book_id=p_book_id))
 ) INTO result;
 RETURN result;
END $$;

CREATE FUNCTION private.accounting_restore(p_book_id uuid,p_data jsonb) RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
DECLARE snapshot jsonb:=p_data->'book'; item jsonb; field text; cutoff text;
BEGIN
 IF jsonb_typeof(snapshot) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Provide a complete accounting backup'; END IF;
 FOREACH field IN ARRAY ARRAY['accounts','journals','parties','documents','allocations'] LOOP
  IF jsonb_typeof(snapshot->field) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Backup is missing the % array',field; END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM public.accounting_journals WHERE book_id=p_book_id) OR EXISTS(SELECT 1 FROM public.accounting_parties WHERE book_id=p_book_id) OR EXISTS(SELECT 1 FROM public.accounting_documents WHERE book_id=p_book_id) OR EXISTS(SELECT 1 FROM public.accounting_allocations WHERE book_id=p_book_id) OR EXISTS(SELECT 1 FROM public.accounting_reconciliations WHERE book_id=p_book_id) OR EXISTS(SELECT 1 FROM public.accounting_import_archives WHERE book_id=p_book_id) THEN RAISE EXCEPTION 'Restore requires an empty book and cannot overwrite financial records'; END IF;
 IF snapshot?'currency' AND snapshot->>'currency'<>'PKR' THEN RAISE EXCEPTION 'Only a PKR backup can be restored'; END IF;
 DELETE FROM public.accounting_accounts WHERE book_id=p_book_id;
 UPDATE public.accounting_books SET locked_through=NULL,name=COALESCE(snapshot->>'name',name),fiscal_start_month=COALESCE((snapshot->>'fiscalStartMonth')::integer,fiscal_start_month) WHERE id=p_book_id;
 PERFORM private.accounting_ingest(p_book_id,snapshot,true,true);
 FOR item IN SELECT * FROM jsonb_array_elements(COALESCE(snapshot->'importArchives','[]')) LOOP
  INSERT INTO public.accounting_import_archives(book_id,id,file_hash,file_name,imported_at,rows) VALUES(p_book_id,item->>'id',item->>'fileHash',item->>'fileName',COALESCE((item->>'importedAt')::timestamptz,now()),item->'rows');
 END LOOP;
 FOR item IN SELECT value FROM jsonb_array_elements(COALESCE(snapshot->'reconciliations','[]')) ORDER BY COALESCE(value->>'fromDate',value->>'from') LOOP
  PERFORM private.accounting_reconcile(p_book_id,jsonb_build_object('id',item->>'id','accountId',item->>'accountId','fromDate',COALESCE(item->>'fromDate',item->>'from'),'toDate',COALESCE(item->>'toDate',item->>'to'),'statementOpening',COALESCE(item->'statementOpening',item->'opening'),'statementClosing',COALESCE(item->'statementClosing',item->'closing'),'lineIds',item->'lineIds','createdAt',COALESCE(item->>'createdAt',item->>'completedAt')),true);
 END LOOP;
 cutoff:=COALESCE(snapshot->>'lockDate',snapshot->>'lockedThrough');
 IF cutoff IS NOT NULL THEN UPDATE public.accounting_books SET locked_through=private.accounting_date(cutoff) WHERE id=p_book_id; END IF;
 PERFORM private.accounting_validate(p_book_id);
END $$;

CREATE FUNCTION private.accounting_write(p_book_id uuid,p_operation uuid,p_expected_revision bigint,p_action text,p_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=private.accounting_actor(); b public.accounting_books; saved public.accounting_operations; intent jsonb:=jsonb_build_object('action',p_action,'data',p_data); outcome jsonb:='{}'; result jsonb; item jsonb; original public.accounting_journals; reverse_id text; d date;
BEGIN
 IF p_operation IS NULL OR p_expected_revision IS NULL OR p_data IS NULL OR jsonb_typeof(p_data)<>'object' THEN RAISE EXCEPTION 'Operation, revision and object payload are required'; END IF;
 SELECT * INTO b FROM public.accounting_books WHERE id=p_book_id AND owner_id=actor FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Book owner access required' USING ERRCODE='42501'; END IF;
 SELECT * INTO saved FROM public.accounting_operations WHERE book_id=p_book_id AND operation=p_operation;
 IF FOUND THEN IF saved.intent<>intent THEN RAISE EXCEPTION 'Operation was already used with different details'; END IF; RETURN saved.result; END IF;
 IF b.revision<>p_expected_revision THEN RAISE EXCEPTION 'The book changed; refresh before saving' USING ERRCODE='40001'; END IF;
 IF p_action='RESTORE' THEN
  PERFORM private.accounting_restore(p_book_id,p_data);
  outcome:=jsonb_build_object('restored',true);
 ELSIF p_action='IMPORT' THEN
  PERFORM private.accounting_ingest(p_book_id,p_data,true);
  IF p_data?'archive' THEN
   item:=p_data->'archive';
   INSERT INTO public.accounting_import_archives(book_id,id,file_hash,file_name,rows) VALUES(p_book_id,COALESCE(item->>'id',item->>'sha256'),item->>'sha256',item->>'fileName',item->'rows');
  END IF;
  FOR item IN SELECT * FROM jsonb_array_elements(COALESCE(p_data->'importArchives','[]')) LOOP
   INSERT INTO public.accounting_import_archives(book_id,id,file_hash,file_name,imported_at,rows) VALUES(p_book_id,item->>'id',item->>'fileHash',item->>'fileName',COALESCE((item->>'importedAt')::timestamptz,now()),item->'rows');
  END LOOP;
  outcome:=jsonb_build_object('importedJournals',jsonb_array_length(COALESCE(p_data->'journals','[]')));
 ELSIF p_action='POST' THEN
  PERFORM private.accounting_ingest(p_book_id,jsonb_build_object('journals',jsonb_build_array(p_data->'journal'),'documents',COALESCE(p_data->'documents','[]'),'allocations',COALESCE(p_data->'allocations','[]')),false);
  outcome:=jsonb_build_object('journalId',p_data->'journal'->>'id');
 ELSIF p_action='SETTINGS' THEN
  UPDATE public.accounting_books SET name=btrim(p_data->>'name') WHERE id=p_book_id;
 ELSIF p_action='ACCOUNT' THEN
  PERFORM private.accounting_put_accounts(p_book_id,jsonb_build_array(p_data->'account'),false);
 ELSIF p_action='DELETE_ACCOUNT' THEN
  DELETE FROM public.accounting_accounts WHERE book_id=p_book_id AND id=p_data->>'accountId' AND control IS NULL AND NOT EXISTS(SELECT 1 FROM public.accounting_lines WHERE book_id=p_book_id AND account_id=p_data->>'accountId') AND NOT EXISTS(SELECT 1 FROM public.accounting_accounts WHERE book_id=p_book_id AND parent_id=p_data->>'accountId');
  IF NOT FOUND THEN RAISE EXCEPTION 'Only unused leaf accounts without a control role can be deleted'; END IF;
 ELSIF p_action='PARTY' THEN
  item:=p_data->'party';
  IF EXISTS(SELECT 1 FROM public.accounting_parties WHERE book_id=p_book_id AND id=item->>'id' AND kind<>item->>'kind') AND EXISTS(SELECT 1 FROM public.accounting_documents WHERE book_id=p_book_id AND party_id=item->>'id') THEN RAISE EXCEPTION 'Used party kind cannot change'; END IF;
  INSERT INTO public.accounting_parties(book_id,id,code,name,kind,email,phone) VALUES(p_book_id,item->>'id',item->>'code',btrim(item->>'name'),item->>'kind',item->>'email',item->>'phone') ON CONFLICT(book_id,id) DO UPDATE SET code=EXCLUDED.code,name=EXCLUDED.name,kind=EXCLUDED.kind,email=EXCLUDED.email,phone=EXCLUDED.phone;
 ELSIF p_action='ALLOCATE' THEN
  PERFORM private.accounting_ingest(p_book_id,jsonb_build_object('allocations',jsonb_build_array(p_data->'allocation')),false);
 ELSIF p_action='UNALLOCATE' THEN
  d:=private.accounting_date(p_data->>'date');
  IF b.locked_through IS NOT NULL AND d<=b.locked_through THEN RAISE EXCEPTION 'The allocation correction period is locked'; END IF;
  UPDATE public.accounting_allocations SET voided_date=d,void_reason=btrim(p_data->>'reason') WHERE book_id=p_book_id AND id=COALESCE(p_data->>'allocationId',p_data->>'id') AND voided_date IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Choose an active allocation to correct'; END IF;
 ELSIF p_action='REVERSE' THEN
  SELECT * INTO original FROM public.accounting_journals WHERE book_id=p_book_id AND id=p_data->>'journalId' AND status='posted';
  IF NOT FOUND OR original.reversal_of IS NOT NULL OR EXISTS(SELECT 1 FROM public.accounting_journals WHERE book_id=p_book_id AND reversal_of=original.id) THEN RAISE EXCEPTION 'Choose an unreversed posted journal'; END IF;
  IF length(btrim(COALESCE(p_data->>'reason','')))<3 THEN RAISE EXCEPTION 'Provide a correction reason'; END IF;
  d:=private.accounting_date(p_data->>'date');
  IF d<original.business_date OR (b.locked_through IS NOT NULL AND d<=b.locked_through) THEN RAISE EXCEPTION 'Choose an unlocked reversal date on or after the original'; END IF;
  IF EXISTS(SELECT 1 FROM public.accounting_lines l WHERE l.book_id=p_book_id AND l.journal_id=original.id AND (EXISTS(SELECT 1 FROM public.accounting_reconciliation_lines r WHERE r.book_id=l.book_id AND r.line_id=l.id) OR EXISTS(SELECT 1 FROM public.accounting_reconciliations r WHERE r.book_id=l.book_id AND r.account_id=l.account_id AND original.business_date<r.from_date))) THEN RAISE EXCEPTION 'A reconciled journal or carried opening balance cannot be reversed'; END IF;
  IF EXISTS(SELECT 1 FROM public.accounting_documents doc JOIN public.accounting_allocations a ON a.book_id=doc.book_id AND (a.document_id=doc.id OR a.payment_id=doc.id) WHERE doc.book_id=p_book_id AND doc.journal_id=original.id AND (a.voided_date IS NULL OR a.voided_date>d)) THEN RAISE EXCEPTION 'A settled document cannot be reversed before its allocation corrections'; END IF;
  reverse_id:=COALESCE(p_data->>'id','reversal-'||p_operation::text);
  INSERT INTO public.accounting_journals(book_id,id,business_date,reference,memo,status,reversal_of,created_by) VALUES(p_book_id,reverse_id,d,'REV '||left(original.reference,140),p_data->>'reason','posted',original.id,actor);
  INSERT INTO public.accounting_lines(book_id,id,journal_id,position,account_id,debit,credit,party_id,document_id,description) SELECT book_id,reverse_id||'-'||position,reverse_id,position,account_id,credit,debit,party_id,document_id,description FROM public.accounting_lines WHERE book_id=p_book_id AND journal_id=original.id;
  UPDATE public.accounting_documents SET status='void',voided_date=d WHERE book_id=p_book_id AND journal_id=original.id;
  outcome:=jsonb_build_object('journalId',reverse_id);
 ELSIF p_action='LOCK' THEN
  d:=private.accounting_date(p_data->>'through');
  IF b.locked_through IS NOT NULL AND d<=b.locked_through THEN RAISE EXCEPTION 'Period lock can only move forward'; END IF;
  UPDATE public.accounting_books SET locked_through=d WHERE id=p_book_id;
 ELSIF p_action='RECONCILE' THEN
  PERFORM private.accounting_reconcile(p_book_id,p_data);
 ELSE RAISE EXCEPTION 'Unknown accounting action'; END IF;
 PERFORM private.accounting_validate(p_book_id);
 UPDATE public.accounting_books SET revision=revision+1 WHERE id=p_book_id RETURNING revision INTO b.revision;
 result:=jsonb_build_object('bookId',p_book_id,'revision',b.revision,'result',outcome);
 INSERT INTO public.accounting_operations(book_id,operation,intent,result) VALUES(p_book_id,p_operation,intent,result);
 INSERT INTO public.accounting_audit(book_id,actor,action,operation,detail) VALUES(p_book_id,actor,p_action,p_operation,jsonb_build_object('revision',b.revision,'result',outcome));
 RETURN result;
END $$;

-- Exposed wrappers are invokers; privileged implementations live in private.
CREATE FUNCTION public.accounting_bootstrap(p_name text DEFAULT 'My business',p_currency text DEFAULT 'PKR',p_fiscal_start_month integer DEFAULT 7,p_accounts jsonb DEFAULT '[]') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT private.accounting_bootstrap(p_name,p_currency,p_fiscal_start_month,p_accounts); $$;
CREATE FUNCTION public.accounting_read(p_book_id uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$ SELECT private.accounting_read(p_book_id); $$;
CREATE FUNCTION public.accounting_write(p_book_id uuid,p_operation uuid,p_expected_revision bigint,p_action text,p_data jsonb) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT private.accounting_write(p_book_id,p_operation,p_expected_revision,p_action,p_data); $$;

DO $$ DECLARE func regprocedure; BEGIN
 FOR func IN SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','private') AND p.proname LIKE 'accounting_%' LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated',func); END LOOP;
END $$;
GRANT USAGE ON SCHEMA private TO authenticated;
GRANT EXECUTE ON FUNCTION public.accounting_bootstrap(text,text,integer,jsonb),public.accounting_read(uuid),public.accounting_write(uuid,uuid,bigint,text,jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION private.accounting_bootstrap(text,text,integer,jsonb),private.accounting_read(uuid),private.accounting_write(uuid,uuid,bigint,text,jsonb) TO authenticated;

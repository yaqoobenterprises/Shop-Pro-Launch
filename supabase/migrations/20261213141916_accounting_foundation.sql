-- Additive, single-owner accrual books. Legacy cashbook records remain untouched.
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
CREATE SCHEMA IF NOT EXISTS private;

CREATE TABLE public.accounting_books (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL UNIQUE REFERENCES auth.users(id),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  currency text NOT NULL DEFAULT 'PKR' CHECK (currency = 'PKR'),
  fiscal_start_month integer NOT NULL DEFAULT 7 CHECK (fiscal_start_month BETWEEN 1 AND 12),
  revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0), locked_through date,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.accounting_accounts (
  book_id uuid NOT NULL REFERENCES public.accounting_books(id), id text NOT NULL CHECK (length(id) BETWEEN 1 AND 150),
  code text NOT NULL CHECK (code ~ '^[0-9]{4,8}$'), name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  type text NOT NULL CHECK (type IN ('asset','liability','equity','income','expense')),
  parent_id text, control text CHECK (control IN ('receivable','payable')),
  posting boolean NOT NULL DEFAULT true, active boolean NOT NULL DEFAULT true, cash boolean NOT NULL DEFAULT false,
  cash_flow_category text CHECK (cash_flow_category IN ('operating','investing','financing')), legacy_account_id text,
  review_required boolean NOT NULL DEFAULT false,
  PRIMARY KEY (book_id,id), UNIQUE (book_id,code),
  FOREIGN KEY (book_id,parent_id) REFERENCES public.accounting_accounts(book_id,id) DEFERRABLE INITIALLY DEFERRED,
  CHECK (id IS DISTINCT FROM parent_id), CHECK (NOT cash OR (type='asset' AND posting AND control IS NULL)),
  CHECK (control IS NULL OR (posting AND NOT cash AND ((control='receivable' AND type='asset') OR (control='payable' AND type='liability'))))
);
CREATE UNIQUE INDEX accounting_one_control ON public.accounting_accounts(book_id,control) WHERE control IS NOT NULL;
CREATE INDEX accounting_account_parent ON public.accounting_accounts(book_id,parent_id);
CREATE TABLE public.accounting_parties (
  book_id uuid NOT NULL REFERENCES public.accounting_books(id), id text NOT NULL CHECK (length(id) BETWEEN 1 AND 150),
  code text NOT NULL CHECK (length(btrim(code)) BETWEEN 1 AND 30), name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  kind text NOT NULL CHECK (kind IN ('customer','supplier')), email text CHECK (length(email)<=254), phone text CHECK (length(phone)<=50),
  PRIMARY KEY (book_id,id), UNIQUE (book_id,code)
);
CREATE TABLE public.accounting_journals (
  book_id uuid NOT NULL REFERENCES public.accounting_books(id), id text NOT NULL CHECK (length(id) BETWEEN 1 AND 150),
  business_date date NOT NULL, reference text NOT NULL CHECK (length(btrim(reference)) BETWEEN 1 AND 150), memo text NOT NULL CHECK (length(btrim(memo)) BETWEEN 1 AND 4000),
  status text NOT NULL CHECK (status IN ('posted','void')), created_at timestamptz NOT NULL DEFAULT now(),
  source_id text CHECK (length(source_id)<=200), reversal_of text, created_by uuid NOT NULL REFERENCES auth.users(id),
  created_tx bigint NOT NULL DEFAULT txid_current(),
  PRIMARY KEY (book_id,id), UNIQUE (book_id,source_id), UNIQUE (book_id,reversal_of), UNIQUE (book_id,reference),
  FOREIGN KEY (book_id,reversal_of) REFERENCES public.accounting_journals(book_id,id)
);
CREATE INDEX accounting_journal_history ON public.accounting_journals(book_id,business_date,created_at,id);
CREATE TABLE public.accounting_documents (
  book_id uuid NOT NULL REFERENCES public.accounting_books(id), id text NOT NULL CHECK (length(id) BETWEEN 1 AND 150),
  party_id text NOT NULL, kind text NOT NULL CHECK (kind IN ('invoice','bill','receipt','payment')),
  business_date date NOT NULL, due_date date, reference text NOT NULL CHECK (length(btrim(reference)) BETWEEN 1 AND 150),
  total bigint NOT NULL CHECK (total BETWEEN 1 AND 9007199254740991), journal_id text NOT NULL,
  status text NOT NULL CHECK (status IN ('posted','void')), voided_date date, PRIMARY KEY (book_id,id),
  FOREIGN KEY (book_id,party_id) REFERENCES public.accounting_parties(book_id,id),
  FOREIGN KEY (book_id,journal_id) REFERENCES public.accounting_journals(book_id,id),
  CHECK (due_date IS NULL OR due_date>=business_date)
);
CREATE INDEX accounting_document_party ON public.accounting_documents(book_id,party_id,business_date,id);
CREATE INDEX accounting_document_journal ON public.accounting_documents(book_id,journal_id);
CREATE TABLE public.accounting_lines (
  book_id uuid NOT NULL REFERENCES public.accounting_books(id), id text NOT NULL CHECK (length(id) BETWEEN 1 AND 200),
  journal_id text NOT NULL, position integer NOT NULL CHECK (position>=0), account_id text NOT NULL,
  debit bigint NOT NULL CHECK (debit BETWEEN 0 AND 9007199254740991), credit bigint NOT NULL CHECK (credit BETWEEN 0 AND 9007199254740991),
  party_id text, document_id text, description text CHECK (length(description)<=1000),
  PRIMARY KEY (book_id,id), UNIQUE (book_id,journal_id,position),
  FOREIGN KEY (book_id,journal_id) REFERENCES public.accounting_journals(book_id,id),
  FOREIGN KEY (book_id,account_id) REFERENCES public.accounting_accounts(book_id,id),
  FOREIGN KEY (book_id,party_id) REFERENCES public.accounting_parties(book_id,id),
  FOREIGN KEY (book_id,document_id) REFERENCES public.accounting_documents(book_id,id) DEFERRABLE INITIALLY DEFERRED,
  CHECK ((debit>0 AND credit=0) OR (credit>0 AND debit=0))
);
CREATE INDEX accounting_line_account ON public.accounting_lines(book_id,account_id,journal_id);
CREATE INDEX accounting_line_party ON public.accounting_lines(book_id,party_id,journal_id);
CREATE INDEX accounting_line_document ON public.accounting_lines(book_id,document_id);
CREATE TABLE public.accounting_allocations (
  book_id uuid NOT NULL REFERENCES public.accounting_books(id), id text NOT NULL CHECK (length(id) BETWEEN 1 AND 150),
  document_id text NOT NULL, payment_id text NOT NULL,
  amount bigint NOT NULL CHECK (amount BETWEEN 1 AND 9007199254740991), business_date date NOT NULL,
  voided_date date, void_reason text, CHECK ((voided_date IS NULL)=(void_reason IS NULL)), CHECK (voided_date IS NULL OR (voided_date>=business_date AND length(btrim(void_reason)) BETWEEN 3 AND 1000)),
  PRIMARY KEY (book_id,id),
  FOREIGN KEY (book_id,document_id) REFERENCES public.accounting_documents(book_id,id),
  FOREIGN KEY (book_id,payment_id) REFERENCES public.accounting_documents(book_id,id), CHECK (document_id<>payment_id)
);
CREATE INDEX accounting_allocation_document ON public.accounting_allocations(book_id,document_id);
CREATE INDEX accounting_allocation_payment ON public.accounting_allocations(book_id,payment_id);
CREATE TABLE public.accounting_import_archives (
  book_id uuid NOT NULL REFERENCES public.accounting_books(id), id text NOT NULL,
  file_hash text NOT NULL CHECK (file_hash ~ '^[a-f0-9]{64}$'), file_name text NOT NULL CHECK (length(file_name) BETWEEN 1 AND 255),
  imported_at timestamptz NOT NULL DEFAULT now(), rows jsonb NOT NULL CHECK (jsonb_typeof(rows)='array'),
  PRIMARY KEY (book_id,id), UNIQUE (book_id,file_hash)
);
CREATE TABLE public.accounting_reconciliations (
  book_id uuid NOT NULL REFERENCES public.accounting_books(id), id text NOT NULL,
  account_id text NOT NULL, from_date date NOT NULL, to_date date NOT NULL,
  statement_opening bigint NOT NULL CHECK (abs(statement_opening::numeric)<=9007199254740991),
  statement_closing bigint NOT NULL CHECK (abs(statement_closing::numeric)<=9007199254740991),
  cleared_movement bigint NOT NULL CHECK (abs(cleared_movement::numeric)<=9007199254740991),
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid NOT NULL REFERENCES auth.users(id),
  PRIMARY KEY (book_id,id), FOREIGN KEY (book_id,account_id) REFERENCES public.accounting_accounts(book_id,id),
  CHECK (to_date>=from_date), CHECK (statement_opening::numeric+cleared_movement=statement_closing::numeric)
);
CREATE INDEX accounting_reconciliation_account ON public.accounting_reconciliations(book_id,account_id,to_date);
CREATE TABLE public.accounting_reconciliation_lines (
  book_id uuid NOT NULL, reconciliation_id text NOT NULL, line_id text NOT NULL,
  PRIMARY KEY (book_id,line_id),
  FOREIGN KEY (book_id,reconciliation_id) REFERENCES public.accounting_reconciliations(book_id,id),
  FOREIGN KEY (book_id,line_id) REFERENCES public.accounting_lines(book_id,id)
);
CREATE INDEX accounting_reconciliation_parent ON public.accounting_reconciliation_lines(book_id,reconciliation_id);
CREATE TABLE public.accounting_operations (
  book_id uuid NOT NULL REFERENCES public.accounting_books(id), operation uuid NOT NULL,
  intent jsonb NOT NULL, result jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (book_id,operation)
);
CREATE TABLE public.accounting_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, book_id uuid NOT NULL REFERENCES public.accounting_books(id),
  actor uuid NOT NULL REFERENCES auth.users(id), action text NOT NULL, operation uuid,
  detail jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX accounting_audit_history ON public.accounting_audit(book_id,id);

-- Writes are possible only through validated transactions, not browser table grants.
DO $$ DECLARE tab text; BEGIN
  FOREACH tab IN ARRAY ARRAY['accounting_books','accounting_accounts','accounting_parties','accounting_journals','accounting_documents','accounting_lines','accounting_allocations','accounting_import_archives','accounting_reconciliations','accounting_reconciliation_lines','accounting_operations','accounting_audit'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',tab);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated',tab);
  END LOOP;
END $$;

CREATE FUNCTION private.accounting_actor() RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid := auth.uid(); sid text := auth.jwt()->>'session_id';
BEGIN
  IF actor IS NULL OR sid IS NULL OR sid !~ '^[0-9a-fA-F-]{36}$'
     OR NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=actor AND NOT COALESCE(u.is_anonymous,false))
     OR NOT EXISTS(SELECT 1 FROM auth.sessions s WHERE s.id=sid::uuid AND s.user_id=actor AND (s.not_after IS NULL OR s.not_after>now())) THEN
    RAISE EXCEPTION 'A live authenticated owner session is required' USING ERRCODE='42501';
  END IF;
  IF EXISTS(SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=actor AND f.status='verified') AND COALESCE(auth.jwt()->>'aal','')<>'aal2' THEN
    RAISE EXCEPTION 'Complete multi-factor authentication to access accounting' USING ERRCODE='42501';
  END IF;
  RETURN actor;
END $$;
CREATE FUNCTION private.accounting_owner(book uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS(SELECT 1 FROM public.accounting_books b WHERE b.id=book AND b.owner_id=private.accounting_actor());
$$;
CREATE POLICY accounting_book_owner ON public.accounting_books FOR SELECT TO authenticated USING(owner_id=(SELECT auth.uid()));
DO $$ DECLARE tab text; BEGIN
  FOREACH tab IN ARRAY ARRAY['accounting_accounts','accounting_parties','accounting_journals','accounting_documents','accounting_lines','accounting_allocations','accounting_import_archives','accounting_reconciliations','accounting_reconciliation_lines','accounting_operations','accounting_audit'] LOOP
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING(private.accounting_owner(book_id))',tab||'_owner',tab);
  END LOOP;
END $$;

CREATE FUNCTION private.accounting_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN RAISE EXCEPTION 'Accounting history is immutable; post a reversal instead'; END $$;
DO $$ DECLARE tab text; BEGIN
  FOREACH tab IN ARRAY ARRAY['accounting_journals','accounting_lines','accounting_import_archives','accounting_reconciliations','accounting_reconciliation_lines','accounting_operations','accounting_audit'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.accounting_immutable()',tab||'_immutable',tab);
  END LOOP;
END $$;
CREATE FUNCTION private.accounting_document_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Accounting documents cannot be deleted'; END IF;
  IF (to_jsonb(NEW)-'status'-'voided_date') IS DISTINCT FROM (to_jsonb(OLD)-'status'-'voided_date') OR OLD.status<>'posted' OR NEW.status<>'void'
     OR NOT EXISTS(SELECT 1 FROM public.accounting_journals j WHERE j.book_id=OLD.book_id AND j.reversal_of=OLD.journal_id AND j.business_date=NEW.voided_date) THEN
    RAISE EXCEPTION 'Accounting document changes require a linked journal reversal';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER accounting_document_immutable BEFORE UPDATE OR DELETE ON public.accounting_documents FOR EACH ROW EXECUTE FUNCTION private.accounting_document_immutable();
CREATE FUNCTION private.accounting_allocation_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Allocation history cannot be deleted'; END IF;
 IF (to_jsonb(NEW)-'voided_date'-'void_reason') IS DISTINCT FROM (to_jsonb(OLD)-'voided_date'-'void_reason') OR OLD.voided_date IS NOT NULL OR NEW.voided_date IS NULL THEN RAISE EXCEPTION 'Allocation corrections must preserve the original amount and source links'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER accounting_allocation_immutable BEFORE UPDATE OR DELETE ON public.accounting_allocations FOR EACH ROW EXECUTE FUNCTION private.accounting_allocation_immutable();
CREATE FUNCTION private.accounting_line_insert() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.accounting_journals WHERE book_id=NEW.book_id AND id=NEW.journal_id AND created_tx=txid_current()) THEN RAISE EXCEPTION 'Posted journals cannot receive additional lines'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER accounting_line_insert BEFORE INSERT ON public.accounting_lines FOR EACH ROW EXECUTE FUNCTION private.accounting_line_insert();

CREATE FUNCTION private.accounting_amount(value text, allow_zero boolean DEFAULT false) RETURNS bigint LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
BEGIN
  IF value IS NULL OR value !~ '^[0-9]{1,16}$' OR value::numeric>9007199254740991 OR (NOT allow_zero AND value::numeric=0) THEN
    RAISE EXCEPTION 'Amounts must be safe integer minor units';
  END IF;
  RETURN value::bigint;
END $$;
CREATE FUNCTION private.accounting_signed_amount(value text) RETURNS bigint LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
BEGIN
  IF value IS NULL OR value !~ '^-?[0-9]{1,16}$' OR abs(value::numeric)>9007199254740991 THEN RAISE EXCEPTION 'Invalid signed minor units'; END IF;
  RETURN value::bigint;
END $$;
CREATE FUNCTION private.accounting_date(value text) RETURNS date LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE d date;
BEGIN
  IF value IS NULL OR value !~ '^\d{4}-\d{2}-\d{2}$' THEN RAISE EXCEPTION 'Use an ISO business date'; END IF;
  d:=value::date;
  IF to_char(d,'YYYY-MM-DD')<>value OR d<'1900-01-01' OR d>(now() AT TIME ZONE 'Asia/Karachi')::date THEN RAISE EXCEPTION 'Invalid or future business date'; END IF;
  RETURN d;
END $$;

CREATE FUNCTION private.accounting_account_json(a public.accounting_accounts) RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT jsonb_strip_nulls(jsonb_build_object('id',a.id,'code',a.code,'name',a.name,'type',a.type,'parentId',a.parent_id,'control',a.control,'posting',a.posting,'active',a.active,'cash',a.cash,'cashFlowCategory',a.cash_flow_category,'legacyAccountId',a.legacy_account_id,'reviewRequired',CASE WHEN a.review_required THEN true END));
$$;
CREATE FUNCTION private.accounting_put_accounts(book uuid, items jsonb, importing boolean DEFAULT false) RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
DECLARE item jsonb; old public.accounting_accounts; parent public.accounting_accounts;
BEGIN
 IF jsonb_typeof(items)<>'array' OR jsonb_array_length(items)>1000 THEN RAISE EXCEPTION 'Provide an account array of at most 1000 accounts'; END IF;
 FOR item IN SELECT * FROM jsonb_array_elements(items) LOOP
  IF NOT COALESCE((item->>'reviewRequired')::boolean,false) THEN item:=item-'reviewRequired'; END IF;
  SELECT * INTO old FROM public.accounting_accounts WHERE book_id=book AND id=item->>'id';
  IF FOUND THEN
   IF importing THEN
    IF private.accounting_account_json(old)<>jsonb_strip_nulls(item) THEN RAISE EXCEPTION 'Existing account differs from imported account: %',old.code; END IF;
    CONTINUE;
   END IF;
   IF (old.type,old.control,old.cash,old.posting,old.parent_id,old.cash_flow_category,old.legacy_account_id) IS DISTINCT FROM (item->>'type',item->>'control',(item->>'cash')::boolean,(item->>'posting')::boolean,item->>'parentId',item->>'cashFlowCategory',item->>'legacyAccountId')
      AND EXISTS(SELECT 1 FROM public.accounting_lines WHERE book_id=book AND account_id=old.id) THEN
    RAISE EXCEPTION 'Used account classification cannot change';
   END IF;
   UPDATE public.accounting_accounts SET code=item->>'code',name=btrim(item->>'name'),type=item->>'type',parent_id=item->>'parentId',control=item->>'control',posting=(item->>'posting')::boolean,active=(item->>'active')::boolean,cash=(item->>'cash')::boolean,cash_flow_category=item->>'cashFlowCategory',legacy_account_id=item->>'legacyAccountId',review_required=COALESCE((item->>'reviewRequired')::boolean,false) WHERE book_id=book AND id=old.id;
  ELSE
   INSERT INTO public.accounting_accounts(book_id,id,code,name,type,parent_id,control,posting,active,cash,cash_flow_category,legacy_account_id,review_required)
    VALUES(book,item->>'id',item->>'code',btrim(item->>'name'),item->>'type',item->>'parentId',item->>'control',(item->>'posting')::boolean,(item->>'active')::boolean,(item->>'cash')::boolean,item->>'cashFlowCategory',item->>'legacyAccountId',COALESCE((item->>'reviewRequired')::boolean,false));
  END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM public.accounting_accounts a JOIN public.accounting_accounts p ON p.book_id=a.book_id AND p.id=a.parent_id WHERE a.book_id=book AND (a.type<>p.type OR p.posting OR p.control IS NOT NULL)) THEN RAISE EXCEPTION 'Account parents must be groups of the same classification'; END IF;
 IF EXISTS(WITH RECURSIVE path AS (SELECT id,parent_id,ARRAY[id] visited,false cycle FROM public.accounting_accounts WHERE book_id=book UNION ALL SELECT p.id,a.parent_id,p.visited||a.id,a.id=ANY(p.visited) FROM path p JOIN public.accounting_accounts a ON a.book_id=book AND a.id=p.parent_id WHERE NOT p.cycle) SELECT 1 FROM path WHERE cycle) THEN RAISE EXCEPTION 'Account hierarchy cannot contain cycles'; END IF;
END $$;

CREATE FUNCTION private.accounting_validate(book uuid) RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.accounting_journals j LEFT JOIN public.accounting_lines l ON l.book_id=j.book_id AND l.journal_id=j.id WHERE j.book_id=book GROUP BY j.id HAVING count(l.id)<2 OR sum(l.debit::numeric)<>sum(l.credit::numeric) OR sum(l.debit::numeric)>9007199254740991) THEN RAISE EXCEPTION 'Every journal requires at least two balanced lines within the safe money limit'; END IF;
 IF EXISTS(SELECT 1 FROM public.accounting_lines l JOIN public.accounting_accounts a ON a.book_id=l.book_id AND a.id=l.account_id LEFT JOIN public.accounting_parties p ON p.book_id=l.book_id AND p.id=l.party_id LEFT JOIN public.accounting_documents d ON d.book_id=l.book_id AND d.id=l.document_id WHERE l.book_id=book AND (NOT a.posting OR (a.control IS NULL AND (l.party_id IS NOT NULL OR l.document_id IS NOT NULL)) OR (a.control IS NOT NULL AND (p.id IS NULL OR d.id IS NULL OR d.party_id<>p.id OR (d.journal_id<>l.journal_id AND NOT EXISTS(SELECT 1 FROM public.accounting_journals r WHERE r.book_id=book AND r.id=l.journal_id AND r.reversal_of=d.journal_id)) OR (a.control='receivable' AND p.kind<>'customer') OR (a.control='payable' AND p.kind<>'supplier'))))) THEN RAISE EXCEPTION 'Control account lines require their matching party and source document'; END IF;
 IF EXISTS(SELECT 1 FROM public.accounting_documents d JOIN public.accounting_parties p ON p.book_id=d.book_id AND p.id=d.party_id JOIN public.accounting_journals j ON j.book_id=d.book_id AND j.id=d.journal_id WHERE d.book_id=book AND (d.business_date<>j.business_date OR (d.status='posted' AND j.status<>'posted') OR (p.kind='customer' AND d.kind NOT IN ('invoice','receipt')) OR (p.kind='supplier' AND d.kind NOT IN ('bill','payment')) OR d.total::numeric<>COALESCE((SELECT sum(CASE WHEN d.kind IN ('invoice','payment') THEN l.debit::numeric-l.credit ELSE l.credit::numeric-l.debit END) FROM public.accounting_lines l JOIN public.accounting_accounts a ON a.book_id=l.book_id AND a.id=l.account_id WHERE l.book_id=d.book_id AND l.document_id=d.id AND l.journal_id=d.journal_id AND l.party_id=d.party_id AND a.control=CASE WHEN p.kind='customer' THEN 'receivable' ELSE 'payable' END),0))) THEN RAISE EXCEPTION 'Document totals and dates must agree with the control-account posting'; END IF;
 IF EXISTS(SELECT 1 FROM public.accounting_documents d WHERE d.book_id=book AND d.kind IN ('receipt','payment') GROUP BY d.journal_id HAVING sum(CASE WHEN d.kind='receipt' THEN d.total::numeric ELSE -d.total::numeric END)<>COALESCE((SELECT sum(l.debit::numeric-l.credit) FROM public.accounting_lines l JOIN public.accounting_accounts a ON a.book_id=l.book_id AND a.id=l.account_id WHERE l.book_id=book AND l.journal_id=d.journal_id AND a.cash),0)) THEN RAISE EXCEPTION 'Receipt and payment totals must agree with the cash movement'; END IF;
 IF EXISTS(SELECT 1 FROM public.accounting_documents d JOIN public.accounting_journals j ON j.book_id=d.book_id AND j.id=d.journal_id WHERE d.book_id=book AND ((d.status='posted' AND (d.voided_date IS NOT NULL OR EXISTS(SELECT 1 FROM public.accounting_journals r WHERE r.book_id=book AND r.reversal_of=j.id))) OR (d.status='void' AND j.status='posted' AND NOT EXISTS(SELECT 1 FROM public.accounting_journals r WHERE r.book_id=book AND r.reversal_of=j.id AND r.business_date=d.voided_date)))) THEN RAISE EXCEPTION 'Document void status must match its reversing journal date'; END IF;
 IF EXISTS(SELECT 1 FROM public.accounting_journals r JOIN public.accounting_journals o ON o.book_id=r.book_id AND o.id=r.reversal_of WHERE r.book_id=book AND (r.status<>'posted' OR o.status<>'posted' OR o.reversal_of IS NOT NULL OR r.business_date<o.business_date OR (SELECT count(*) FROM public.accounting_lines l WHERE l.book_id=book AND l.journal_id=r.id)<>(SELECT count(*) FROM public.accounting_lines l WHERE l.book_id=book AND l.journal_id=o.id) OR EXISTS(SELECT 1 FROM public.accounting_lines l LEFT JOIN public.accounting_lines s ON s.book_id=l.book_id AND s.journal_id=o.id AND s.position=l.position WHERE l.book_id=book AND l.journal_id=r.id AND (s.id IS NULL OR (l.account_id,l.party_id,l.document_id,l.debit,l.credit) IS DISTINCT FROM (s.account_id,s.party_id,s.document_id,s.credit,s.debit))))) THEN RAISE EXCEPTION 'A reversal must preserve every original line with opposite debits and credits'; END IF;
 IF EXISTS(SELECT 1 FROM public.accounting_allocations a JOIN public.accounting_documents d ON d.book_id=a.book_id AND d.id=a.document_id JOIN public.accounting_documents p ON p.book_id=a.book_id AND p.id=a.payment_id WHERE a.book_id=book AND ((d.status<>'posted' AND (a.voided_date IS NULL OR d.voided_date IS NULL OR a.voided_date>d.voided_date)) OR (p.status<>'posted' AND (a.voided_date IS NULL OR p.voided_date IS NULL OR a.voided_date>p.voided_date)) OR d.party_id<>p.party_id OR NOT ((d.kind='invoice' AND p.kind='receipt') OR (d.kind='bill' AND p.kind='payment')) OR a.business_date<greatest(d.business_date,p.business_date))) THEN RAISE EXCEPTION 'Allocations require matching posted documents for the same party and a valid settlement date'; END IF;
 IF EXISTS(WITH events AS (SELECT document_id id,business_date event_date,amount::numeric delta FROM public.accounting_allocations WHERE book_id=book UNION ALL SELECT payment_id,business_date,amount::numeric FROM public.accounting_allocations WHERE book_id=book UNION ALL SELECT document_id,voided_date,-amount::numeric FROM public.accounting_allocations WHERE book_id=book AND voided_date IS NOT NULL UNION ALL SELECT payment_id,voided_date,-amount::numeric FROM public.accounting_allocations WHERE book_id=book AND voided_date IS NOT NULL), balances AS (SELECT id,event_date,sum(sum(delta)) OVER(PARTITION BY id ORDER BY event_date) amount FROM events GROUP BY id,event_date) SELECT 1 FROM balances b JOIN public.accounting_documents d ON d.book_id=book AND d.id=b.id WHERE b.amount>d.total OR b.amount<0) THEN RAISE EXCEPTION 'Allocation exceeds document or payment balance at a historical settlement date'; END IF;
 IF EXISTS(SELECT 1 FROM public.accounting_lines l JOIN public.accounting_journals j ON j.book_id=l.book_id AND j.id=l.journal_id WHERE l.book_id=book AND j.status='posted' GROUP BY l.account_id HAVING abs(sum(l.debit::numeric-l.credit))>9007199254740991) THEN RAISE EXCEPTION 'Account balance exceeds the safe money limit'; END IF;
 IF (SELECT COALESCE(sum(l.debit::numeric),0) FROM public.accounting_lines l JOIN public.accounting_journals j ON j.book_id=l.book_id AND j.id=l.journal_id WHERE l.book_id=book AND j.status='posted')>9007199254740991 THEN RAISE EXCEPTION 'Book debit turnover exceeds the safe money limit'; END IF;
END $$;

-- Also protects against malformed privileged inserts at transaction commit.
CREATE FUNCTION private.accounting_deferred_validate() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE journal text; n integer; debit numeric; credit numeric;
BEGIN
 IF TG_TABLE_NAME='accounting_journals' THEN journal:=NEW.id; ELSE journal:=NEW.journal_id; END IF;
 SELECT count(*),COALESCE(sum(l.debit::numeric),0),COALESCE(sum(l.credit::numeric),0) INTO n,debit,credit FROM public.accounting_lines l WHERE l.book_id=NEW.book_id AND l.journal_id=journal;
 IF n<2 OR debit<>credit OR debit>9007199254740991 THEN RAISE EXCEPTION 'Every journal requires at least two balanced lines within the safe money limit'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER accounting_journal_balanced AFTER INSERT ON public.accounting_journals DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.accounting_deferred_validate();
CREATE CONSTRAINT TRIGGER accounting_line_balanced AFTER INSERT ON public.accounting_lines DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.accounting_deferred_validate();

CREATE FUNCTION private.accounting_ingest(book uuid, data jsonb, importing boolean, restoring boolean DEFAULT false) RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
DECLARE item jsonb; line jsonb; ordinal integer; locked date; actor uuid:=private.accounting_actor();
BEGIN
 SELECT locked_through INTO locked FROM public.accounting_books WHERE id=book;
 IF jsonb_typeof(COALESCE(data->'journals','[]'))<>'array' OR jsonb_array_length(COALESCE(data->'journals','[]'))>10000 THEN RAISE EXCEPTION 'Invalid journal batch'; END IF;
 PERFORM private.accounting_put_accounts(book,COALESCE(data->'accounts','[]'),true);
 FOR item IN SELECT * FROM jsonb_array_elements(COALESCE(data->'parties','[]')) LOOP
  INSERT INTO public.accounting_parties(book_id,id,code,name,kind,email,phone) VALUES(book,item->>'id',item->>'code',btrim(item->>'name'),item->>'kind',item->>'email',item->>'phone');
 END LOOP;
 FOR item IN SELECT value FROM jsonb_array_elements(COALESCE(data->'journals','[]')) ORDER BY (value->>'reversalOf' IS NOT NULL) LOOP
  IF item->>'reversalOf' IS NOT NULL AND NOT restoring THEN RAISE EXCEPTION 'Use the reversal action for corrections'; END IF;
  IF item->>'status'<>'posted' AND NOT (importing AND item->>'status'='void') THEN RAISE EXCEPTION 'Only posted journals can be saved'; END IF;
  IF locked IS NOT NULL AND private.accounting_date(item->>'date')<=locked THEN RAISE EXCEPTION 'The accounting period is locked'; END IF;
  INSERT INTO public.accounting_journals(book_id,id,business_date,reference,memo,status,created_at,source_id,reversal_of,created_by)
   VALUES(book,item->>'id',private.accounting_date(item->>'date'),COALESCE(item->>'reference',''),COALESCE(item->>'memo',''),item->>'status',COALESCE((item->>'createdAt')::timestamptz,now()),item->>'sourceId',item->>'reversalOf',actor);
 END LOOP;
 FOR item IN SELECT * FROM jsonb_array_elements(COALESCE(data->'documents','[]')) LOOP
  INSERT INTO public.accounting_documents(book_id,id,party_id,kind,business_date,due_date,reference,total,journal_id,status,voided_date)
   VALUES(book,item->>'id',item->>'partyId',item->>'kind',private.accounting_date(item->>'date'),CASE WHEN item->>'dueDate' IS NOT NULL THEN (item->>'dueDate')::date END,COALESCE(item->>'reference',''),private.accounting_amount(item->>'total'),item->>'journalId',item->>'status',CASE WHEN item->>'voidedDate' IS NOT NULL THEN private.accounting_date(item->>'voidedDate') END);
 END LOOP;
 FOR item IN SELECT * FROM jsonb_array_elements(COALESCE(data->'journals','[]')) LOOP
  IF jsonb_typeof(item->'lines')<>'array' OR jsonb_array_length(item->'lines')>200 THEN RAISE EXCEPTION 'Journal requires a line array with at most 200 lines'; END IF;
  ordinal:=0;
  FOR line IN SELECT * FROM jsonb_array_elements(item->'lines') LOOP
   IF NOT EXISTS(SELECT 1 FROM public.accounting_accounts a WHERE a.book_id=book AND a.id=line->>'accountId' AND a.posting AND (a.active OR importing)) THEN RAISE EXCEPTION 'Choose an active posting account'; END IF;
   INSERT INTO public.accounting_lines(book_id,id,journal_id,position,account_id,debit,credit,party_id,document_id,description)
    VALUES(book,line->>'id',item->>'id',ordinal,line->>'accountId',private.accounting_amount(line->>'debit',true),private.accounting_amount(line->>'credit',true),line->>'partyId',line->>'documentId',line->>'description');
   ordinal:=ordinal+1;
  END LOOP;
 END LOOP;
 FOR item IN SELECT * FROM jsonb_array_elements(COALESCE(data->'allocations','[]')) LOOP
  IF locked IS NOT NULL AND private.accounting_date(item->>'date')<=locked THEN RAISE EXCEPTION 'The settlement period is locked'; END IF;
  IF item->>'voidedDate' IS NOT NULL AND NOT restoring THEN RAISE EXCEPTION 'Use the allocation correction action'; END IF;
  INSERT INTO public.accounting_allocations(book_id,id,document_id,payment_id,amount,business_date,voided_date,void_reason) VALUES(book,item->>'id',item->>'documentId',item->>'paymentId',private.accounting_amount(item->>'amount'),private.accounting_date(item->>'date'),CASE WHEN item->>'voidedDate' IS NOT NULL THEN private.accounting_date(item->>'voidedDate') END,item->>'voidReason');
 END LOOP;
 PERFORM private.accounting_validate(book);
END $$;

DO $$ DECLARE func regprocedure; BEGIN
 FOR func IN SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='private' AND p.proname LIKE 'accounting_%' LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated',func); END LOOP;
END $$;

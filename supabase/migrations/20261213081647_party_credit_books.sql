-- Additive customer/supplier subledgers. No historical cashbook entries are reclassified.
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
CREATE TABLE public.party_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), organization_id UUID NOT NULL REFERENCES public.organizations(id),
  kind TEXT NOT NULL CHECK(kind IN ('CUSTOMER','SUPPLIER')), name TEXT NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 100),
  phone TEXT NOT NULL DEFAULT '' CHECK(length(phone)<=40), notes TEXT NOT NULL DEFAULT '' CHECK(length(notes)<=500),
  active BOOLEAN NOT NULL DEFAULT true, version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE(organization_id,id)
);
CREATE INDEX party_contact_page ON public.party_contacts(organization_id,kind,active,lower(name),id);
CREATE TABLE public.party_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), organization_id UUID NOT NULL, party_id UUID NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('OPENING','SALE','BILL')), amount_minor BIGINT NOT NULL CHECK(amount_minor BETWEEN 1 AND 999999999999),
  business_date DATE NOT NULL, due_date DATE, reference TEXT NOT NULL DEFAULT '' CHECK(length(reference)<=100),
  note TEXT NOT NULL DEFAULT '' CHECK(length(note)<=500), created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), voided_at TIMESTAMPTZ, void_reason TEXT,
  voided_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  CHECK(due_date IS NULL OR due_date>=business_date), CHECK((voided_at IS NULL)=(void_reason IS NULL)),
  UNIQUE(organization_id,party_id,id), FOREIGN KEY(organization_id,party_id) REFERENCES public.party_contacts(organization_id,id)
);
CREATE INDEX party_document_page ON public.party_documents(organization_id,party_id,created_at DESC,id DESC);
CREATE TABLE public.party_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), organization_id UUID NOT NULL, party_id UUID NOT NULL,
  amount_minor BIGINT NOT NULL CHECK(amount_minor BETWEEN 1 AND 999999999999), opening BOOLEAN NOT NULL DEFAULT false,
  account_id UUID, business_date DATE NOT NULL, reference TEXT NOT NULL DEFAULT '' CHECK(length(reference)<=100),
  note TEXT NOT NULL DEFAULT '' CHECK(length(note)<=500), created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), voided_at TIMESTAMPTZ, void_reason TEXT,
  voided_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  CHECK(opening=(account_id IS NULL)), CHECK((voided_at IS NULL)=(void_reason IS NULL)),
  UNIQUE(organization_id,id), UNIQUE(organization_id,party_id,id),
  FOREIGN KEY(organization_id,party_id) REFERENCES public.party_contacts(organization_id,id),
  FOREIGN KEY(account_id,organization_id) REFERENCES public.payment_accounts(id,organization_id)
);
CREATE INDEX party_payment_page ON public.party_payments(organization_id,party_id,created_at DESC,id DESC);
CREATE TABLE public.party_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), organization_id UUID NOT NULL, party_id UUID NOT NULL,
  payment_id UUID NOT NULL, document_id UUID NOT NULL, amount_minor BIGINT NOT NULL CHECK(amount_minor>0),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  voided_at TIMESTAMPTZ, void_reason TEXT, voided_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  FOREIGN KEY(organization_id,party_id,payment_id) REFERENCES public.party_payments(organization_id,party_id,id),
  FOREIGN KEY(organization_id,party_id,document_id) REFERENCES public.party_documents(organization_id,party_id,id)
);
CREATE INDEX party_allocation_payment ON public.party_allocations(organization_id,payment_id);
CREATE INDEX party_allocation_document ON public.party_allocations(organization_id,document_id);
CREATE TABLE public.party_operations (
  organization_id UUID NOT NULL REFERENCES public.organizations(id), operation UUID NOT NULL, actor UUID NOT NULL,
  intent JSONB NOT NULL, result JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY(organization_id,operation)
);
ALTER TABLE public.account_ledger_entries ADD COLUMN party_payment_id UUID;
ALTER TABLE public.account_ledger_entries ADD CONSTRAINT account_ledger_party_payment_fk
  FOREIGN KEY(organization_id,party_payment_id) REFERENCES public.party_payments(organization_id,id);
ALTER TABLE public.account_ledger_entries ADD CONSTRAINT account_ledger_party_source_check
  CHECK(party_payment_id IS NULL OR (transaction_id IS NULL AND transfer_id IS NULL));
ALTER TABLE public.account_ledger_entries DROP CONSTRAINT account_ledger_entries_entry_type_check;
ALTER TABLE public.account_ledger_entries ADD CONSTRAINT account_ledger_entries_entry_type_check CHECK(entry_type IN (
  'OPENING_BALANCE','INCOME','EXPENSE','CAPITAL','INVESTMENT','WITHDRAWAL','ADJUSTMENT','TRANSFER_IN','TRANSFER_OUT','REVERSAL',
  'CUSTOMER_RECEIPT','SUPPLIER_PAYMENT','PARTY_REVERSAL'));
CREATE UNIQUE INDEX account_ledger_party_posting ON public.account_ledger_entries(party_payment_id,entry_type) WHERE party_payment_id IS NOT NULL;

CREATE FUNCTION private.party_role(shop UUID) RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT private.inventory_role(shop) WHERE private.inventory_role(shop) IN ('OWNER','MANAGER');
$$;
DO $$ DECLARE tab TEXT; BEGIN
  FOREACH tab IN ARRAY ARRAY['party_contacts','party_documents','party_payments','party_allocations','party_operations'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',tab);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated',tab);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING(private.party_role(organization_id) IS NOT NULL)',tab||'_scope',tab);
  END LOOP;
END $$;
CREATE VIEW private.party_document_balances WITH(security_invoker=true) AS
  SELECT d.*, d.amount_minor-COALESCE((SELECT sum(a.amount_minor) FROM public.party_allocations a
    JOIN public.party_payments p ON p.organization_id=a.organization_id AND p.id=a.payment_id
    WHERE a.organization_id=d.organization_id AND a.document_id=d.id AND a.voided_at IS NULL AND p.voided_at IS NULL),0)::BIGINT AS remaining_minor
  FROM public.party_documents d;
CREATE VIEW private.party_payment_balances WITH(security_invoker=true) AS
  SELECT p.*, p.amount_minor-COALESCE((SELECT sum(a.amount_minor) FROM public.party_allocations a
    JOIN public.party_documents d ON d.organization_id=a.organization_id AND d.id=a.document_id
    WHERE a.organization_id=p.organization_id AND a.payment_id=p.id AND a.voided_at IS NULL AND d.voided_at IS NULL),0)::BIGINT AS remaining_minor
  FROM public.party_payments p;
REVOKE ALL ON private.party_document_balances,private.party_payment_balances FROM PUBLIC,anon,authenticated;
CREATE FUNCTION private.party_amount(value TEXT) RETURNS BIGINT LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
BEGIN
  IF value IS NULL OR value !~ '^[0-9]{1,12}$' OR value::BIGINT<=0 THEN RAISE EXCEPTION 'Enter a positive amount with at most two decimal places'; END IF;
  RETURN value::BIGINT;
END $$;
CREATE FUNCTION private.party_today(shop UUID) RETURNS DATE LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT (now() AT TIME ZONE timezone)::DATE FROM public.organizations WHERE id=shop;
$$;
CREATE FUNCTION private.party_date(shop UUID,value TEXT) RETURNS DATE LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE result DATE;
BEGIN
  IF value IS NULL OR value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RAISE EXCEPTION 'Choose a valid business date'; END IF;
  result:=value::DATE;
  IF result>private.party_today(shop) THEN RAISE EXCEPTION 'Business date cannot be in the future'; END IF;
  RETURN result;
END $$;
CREATE FUNCTION private.party_contact_json(c public.party_contacts) RETURNS JSONB LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT jsonb_build_object('id',c.id,'kind',c.kind,'name',c.name,'phone',c.phone,'notes',c.notes,'active',c.active,'version',c.version,
    'dueMinor',COALESCE((SELECT sum(remaining_minor) FROM private.party_document_balances WHERE organization_id=c.organization_id AND party_id=c.id AND voided_at IS NULL),0)::TEXT,
    'advanceMinor',COALESCE((SELECT sum(remaining_minor) FROM private.party_payment_balances WHERE organization_id=c.organization_id AND party_id=c.id AND voided_at IS NULL),0)::TEXT,
    'overdueMinor',COALESCE((SELECT sum(remaining_minor) FROM private.party_document_balances WHERE organization_id=c.organization_id AND party_id=c.id AND voided_at IS NULL AND due_date<private.party_today(c.organization_id)),0)::TEXT);
$$;
-- Only the dispatcher granted in the next migration may post party cash movements.
CREATE FUNCTION private.party_cash(p public.party_payments,party_kind TEXT,reverse BOOLEAN DEFAULT false) RETURNS VOID
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE delta BIGINT; balance BIGINT;
BEGIN
  IF p.opening THEN RETURN; END IF;
  delta:=p.amount_minor*CASE WHEN party_kind='CUSTOMER' THEN 1 ELSE -1 END*CASE WHEN reverse THEN -1 ELSE 1 END;
  UPDATE public.payment_accounts SET balance_paisa=balance_paisa+delta,current_balance=(balance_paisa+delta)::NUMERIC/100
    WHERE id=p.account_id AND organization_id=p.organization_id AND is_active
      AND (balance_paisa::NUMERIC+delta) BETWEEN -9007199254740991 AND 9007199254740991
    RETURNING balance_paisa INTO balance;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment account is unavailable, inactive or exceeds the supported balance'; END IF;
  INSERT INTO public.account_ledger_entries(organization_id,account_id,party_payment_id,entry_type,amount_paisa,balance_after_paisa,business_date,created_by)
    VALUES(p.organization_id,p.account_id,p.id,CASE WHEN reverse THEN 'PARTY_REVERSAL' WHEN party_kind='CUSTOMER' THEN 'CUSTOMER_RECEIPT' ELSE 'SUPPLIER_PAYMENT' END,
      delta,balance,CASE WHEN reverse THEN private.party_today(p.organization_id) ELSE p.business_date END,auth.uid());
END $$;
REVOKE ALL ON FUNCTION private.party_role(UUID),private.party_amount(TEXT),private.party_today(UUID),private.party_date(UUID,TEXT),
  private.party_contact_json(public.party_contacts),private.party_cash(public.party_payments,TEXT,BOOLEAN) FROM PUBLIC,anon,authenticated;

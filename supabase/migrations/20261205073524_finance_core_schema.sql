-- New books are separate from the historical cashbook. No shop is activated by migration.
SET LOCAL lock_timeout='5s';
CREATE TABLE public.finance_settings (
  organization_id UUID PRIMARY KEY REFERENCES public.organizations(id),
  state TEXT NOT NULL DEFAULT 'SETUP' CHECK(state IN ('SETUP','ACTIVE')),
  currency TEXT NOT NULL DEFAULT 'PKR' CHECK(currency='PKR'),
  timezone TEXT NOT NULL DEFAULT 'Asia/Karachi' CHECK(timezone='Asia/Karachi'),
  cutover_date DATE NOT NULL, fiscal_start_month INTEGER NOT NULL CHECK(fiscal_start_month BETWEEN 1 AND 12),
  next_number BIGINT NOT NULL DEFAULT 1, created_by UUID NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE public.finance_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), organization_id UUID NOT NULL REFERENCES public.organizations(id),
  code TEXT NOT NULL, name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('ASSET','LIABILITY','EQUITY','INCOME','EXPENSE')),
  payment BOOLEAN NOT NULL DEFAULT FALSE, active BOOLEAN NOT NULL DEFAULT TRUE,
  payment_kind TEXT CHECK(payment_kind IN ('CASH','BANK','WALLET')),
  UNIQUE(organization_id,code), UNIQUE(organization_id,id)
);
CREATE TABLE public.finance_parties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), organization_id UUID NOT NULL REFERENCES public.organizations(id),
  name TEXT NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 160),
  customer BOOLEAN NOT NULL DEFAULT FALSE, supplier BOOLEAN NOT NULL DEFAULT FALSE,
  phone TEXT NOT NULL DEFAULT '', terms_days INTEGER CHECK(terms_days BETWEEN 0 AND 365),
  active BOOLEAN NOT NULL DEFAULT TRUE, version INTEGER NOT NULL DEFAULT 1,
  UNIQUE(organization_id,id), CHECK(customer OR supplier)
);
CREATE TABLE public.finance_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), organization_id UUID NOT NULL REFERENCES public.organizations(id),
  name TEXT NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 160),
  kind TEXT NOT NULL CHECK(kind IN ('GOODS','PAPER','SERVICE','TONER')),
  unit TEXT NOT NULL DEFAULT 'piece', pack_quantity NUMERIC(20,6) NOT NULL DEFAULT 1 CHECK(pack_quantity>0),
  price_paisa BIGINT NOT NULL DEFAULT 0 CHECK(price_paisa>=0),
  quantity NUMERIC(20,6) NOT NULL DEFAULT 0 CHECK(quantity>=0),
  value_paisa BIGINT NOT NULL DEFAULT 0 CHECK(value_paisa>=0),
  low_stock NUMERIC(20,6) NOT NULL DEFAULT 0 CHECK(low_stock>=0),
  last_stock_date DATE, toner_level TEXT CHECK(toner_level IN ('OK','LOW','REPLACE')),
  last_replaced DATE, active BOOLEAN NOT NULL DEFAULT TRUE, version INTEGER NOT NULL DEFAULT 1,
  UNIQUE(organization_id,id), CHECK(quantity<>0 OR value_paisa=0),
  CHECK(kind IN ('GOODS','PAPER') OR (quantity=0 AND value_paisa=0))
);
CREATE TABLE public.finance_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), organization_id UUID NOT NULL REFERENCES public.organizations(id),
  party_id UUID, title TEXT NOT NULL CHECK(length(btrim(title)) BETWEEN 1 AND 200),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','READY','DELIVERED','CANCELLED')),
  due_date DATE, notes TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL DEFAULT 1,
  created_by UUID NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY(organization_id,party_id) REFERENCES public.finance_parties(organization_id,id), UNIQUE(organization_id,id)
);
CREATE TABLE public.finance_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), organization_id UUID NOT NULL REFERENCES public.organizations(id),
  operation_id UUID NOT NULL, number TEXT NOT NULL, sequence_number BIGINT NOT NULL, kind TEXT NOT NULL,
  business_date DATE NOT NULL, document_date DATE NOT NULL, due_date DATE,
  party_id UUID, job_id UUID, reference_id UUID, total_paisa BIGINT NOT NULL DEFAULT 0 CHECK(total_paisa>=0),
  details JSONB NOT NULL DEFAULT '{}', created_by UUID NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(organization_id,id), UNIQUE(organization_id,operation_id), UNIQUE(organization_id,number), UNIQUE(organization_id,sequence_number),
  FOREIGN KEY(organization_id,party_id) REFERENCES public.finance_parties(organization_id,id),
  FOREIGN KEY(organization_id,job_id) REFERENCES public.finance_jobs(organization_id,id),
  FOREIGN KEY(organization_id,reference_id) REFERENCES public.finance_documents(organization_id,id)
);
CREATE INDEX finance_job_sales ON public.finance_documents(organization_id,job_id) WHERE kind='SALE';
CREATE TABLE public.finance_document_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), organization_id UUID NOT NULL, document_id UUID NOT NULL,
  position BIGINT GENERATED ALWAYS AS IDENTITY,
  item_id UUID, description TEXT NOT NULL, quantity NUMERIC(20,6) NOT NULL CHECK(quantity>0),
  entered_quantity NUMERIC(20,6) NOT NULL DEFAULT 1 CHECK(entered_quantity>0),
  conversion_factor NUMERIC(20,6) NOT NULL DEFAULT 1 CHECK(conversion_factor>0), entered_unit TEXT NOT NULL DEFAULT 'unit',
  rate_paisa BIGINT NOT NULL CHECK(rate_paisa>=0), listed_rate_paisa BIGINT NOT NULL DEFAULT 0 CHECK(listed_rate_paisa>=0),
  discount_paisa BIGINT NOT NULL DEFAULT 0 CHECK(discount_paisa>=0),
  total_paisa BIGINT NOT NULL CHECK(total_paisa>=0), cost_paisa BIGINT NOT NULL DEFAULT 0 CHECK(cost_paisa>=0),
  FOREIGN KEY(organization_id,document_id) REFERENCES public.finance_documents(organization_id,id),
  FOREIGN KEY(organization_id,item_id) REFERENCES public.finance_items(organization_id,id), UNIQUE(organization_id,id)
);
CREATE TABLE public.finance_journals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), organization_id UUID NOT NULL, document_id UUID NOT NULL,
  UNIQUE(organization_id,document_id), UNIQUE(organization_id,id),
  FOREIGN KEY(organization_id,document_id) REFERENCES public.finance_documents(organization_id,id)
);
CREATE TABLE public.finance_journal_lines (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, organization_id UUID NOT NULL,
  journal_id UUID NOT NULL, account_id UUID NOT NULL, party_id UUID,
  amount_paisa BIGINT NOT NULL CHECK(amount_paisa<>0),
  FOREIGN KEY(organization_id,journal_id) REFERENCES public.finance_journals(organization_id,id),
  FOREIGN KEY(organization_id,account_id) REFERENCES public.finance_accounts(organization_id,id),
  FOREIGN KEY(organization_id,party_id) REFERENCES public.finance_parties(organization_id,id)
);
CREATE TABLE public.finance_allocations (
  organization_id UUID NOT NULL, payment_id UUID NOT NULL, event_id UUID NOT NULL, invoice_id UUID NOT NULL,
  amount_paisa BIGINT NOT NULL CHECK(amount_paisa<>0), PRIMARY KEY(event_id,payment_id,invoice_id),
  FOREIGN KEY(organization_id,payment_id) REFERENCES public.finance_documents(organization_id,id),
  FOREIGN KEY(organization_id,event_id) REFERENCES public.finance_documents(organization_id,id),
  FOREIGN KEY(organization_id,invoice_id) REFERENCES public.finance_documents(organization_id,id)
);
CREATE UNIQUE INDEX finance_one_reversal ON public.finance_documents(organization_id,reference_id) WHERE kind='REVERSAL';
CREATE TABLE public.finance_return_lines (
  organization_id UUID NOT NULL, document_id UUID NOT NULL, source_line_id UUID NOT NULL,
  quantity NUMERIC(20,6) NOT NULL CHECK(quantity>0), amount_paisa BIGINT NOT NULL CHECK(amount_paisa>=0),
  cost_paisa BIGINT NOT NULL CHECK(cost_paisa>=0), PRIMARY KEY(document_id,source_line_id),
  FOREIGN KEY(organization_id,document_id) REFERENCES public.finance_documents(organization_id,id),
  FOREIGN KEY(organization_id,source_line_id) REFERENCES public.finance_document_lines(organization_id,id)
);
CREATE TABLE public.finance_stock_movements (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, organization_id UUID NOT NULL,
  document_id UUID NOT NULL, item_id UUID NOT NULL, business_date DATE NOT NULL,
  quantity NUMERIC(20,6) NOT NULL, value_paisa BIGINT NOT NULL, reason TEXT NOT NULL,
  FOREIGN KEY(organization_id,document_id) REFERENCES public.finance_documents(organization_id,id),
  FOREIGN KEY(organization_id,item_id) REFERENCES public.finance_items(organization_id,id),
  CHECK(quantity<>0 OR value_paisa<>0)
);
CREATE TABLE public.finance_operations (
  organization_id UUID NOT NULL REFERENCES public.organizations(id), operation_id UUID NOT NULL,
  actor_id UUID NOT NULL, payload JSONB NOT NULL, payload_hash TEXT NOT NULL,
  receipt JSONB, PRIMARY KEY(organization_id,operation_id)
);
CREATE TABLE public.finance_periods (
  organization_id UUID NOT NULL REFERENCES public.organizations(id), month_start DATE NOT NULL,
  closed BOOLEAN NOT NULL DEFAULT FALSE, PRIMARY KEY(organization_id,month_start),
  CHECK(month_start=date_trunc('month',month_start)::DATE)
);
CREATE TABLE public.finance_audit (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, organization_id UUID NOT NULL REFERENCES public.organizations(id),
  actor_id UUID NOT NULL, action TEXT NOT NULL, entity_id UUID, reason TEXT NOT NULL DEFAULT '',
  details JSONB NOT NULL DEFAULT '{}', created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE public.finance_cash_counts (
  organization_id UUID NOT NULL, document_id UUID NOT NULL, account_id UUID NOT NULL,
  expected_paisa BIGINT NOT NULL, counted_paisa BIGINT NOT NULL, PRIMARY KEY(document_id,account_id),
  FOREIGN KEY(organization_id,document_id) REFERENCES public.finance_documents(organization_id,id),
  FOREIGN KEY(organization_id,account_id) REFERENCES public.finance_accounts(organization_id,id)
);
CREATE TABLE public.finance_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), organization_id UUID NOT NULL REFERENCES public.organizations(id),
  name TEXT NOT NULL, acquisition_date DATE NOT NULL, cost_paisa BIGINT NOT NULL CHECK(cost_paisa>=0),
  depreciation_paisa BIGINT NOT NULL DEFAULT 0 CHECK(depreciation_paisa>=0 AND depreciation_paisa<=cost_paisa),
  version INTEGER NOT NULL DEFAULT 1, document_id UUID, active BOOLEAN NOT NULL DEFAULT TRUE,
  FOREIGN KEY(organization_id,document_id) REFERENCES public.finance_documents(organization_id,id), UNIQUE(organization_id,id)
);
CREATE INDEX finance_documents_period ON public.finance_documents(organization_id,business_date,id);
CREATE INDEX finance_documents_party ON public.finance_documents(organization_id,party_id,business_date,id);
CREATE INDEX finance_document_lines_document ON public.finance_document_lines(organization_id,document_id);
CREATE INDEX finance_journal_lines_account ON public.finance_journal_lines(organization_id,account_id,journal_id);
CREATE INDEX finance_journal_lines_party ON public.finance_journal_lines(organization_id,party_id,account_id);
CREATE INDEX finance_stock_history ON public.finance_stock_movements(organization_id,item_id,business_date,id);
CREATE INDEX finance_jobs_state ON public.finance_jobs(organization_id,status,due_date,id);
CREATE INDEX finance_allocations_invoice ON public.finance_allocations(organization_id,invoice_id);
CREATE INDEX finance_allocations_payment ON public.finance_allocations(organization_id,payment_id);
CREATE INDEX finance_document_reference ON public.finance_documents(organization_id,reference_id,kind);

-- All access uses bounded authorized RPCs; table access cannot reveal cost fields to cashiers.
DO $$ DECLARE t TEXT; BEGIN
  FOREACH t IN ARRAY ARRAY['settings','accounts','parties','items','jobs','documents','document_lines','journals',
      'journal_lines','allocations','return_lines','stock_movements','operations','periods','audit','cash_counts','assets'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY','finance_'||t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated','finance_'||t);
  END LOOP;
END $$;

CREATE FUNCTION private.finance_immutable()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path='' AS $$
BEGIN RAISE EXCEPTION 'Posted financial history is immutable; use a linked reversal'; END;
$$;
DO $$ DECLARE t TEXT; BEGIN
  FOREACH t IN ARRAY ARRAY['documents','document_lines','journals','journal_lines','allocations','return_lines','stock_movements','cash_counts','audit'] LOOP
    EXECUTE format('CREATE TRIGGER immutable_finance BEFORE UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.finance_immutable()','finance_'||t);
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION private.finance_immutable() FROM PUBLIC,anon,authenticated;

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
-- Additive customer/supplier subledgers. No historical cashbook entries are reclassified.
-- Existing inventory contact IDs are the canonical party IDs.
ALTER TABLE public.inventory_parties
  ADD COLUMN phone text NOT NULL DEFAULT '' CHECK (length(phone) <= 40),
  ADD COLUMN notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 500),
  ADD COLUMN active boolean NOT NULL DEFAULT true,
  ADD COLUMN version integer NOT NULL DEFAULT 1;

-- Staff who can read stock retain the existing contact fields and active status.
REVOKE SELECT ON public.inventory_parties FROM authenticated;
GRANT SELECT (id,organization_id,kind,name,active) ON public.inventory_parties TO authenticated;

CREATE INDEX party_contact_page
  ON public.inventory_parties (organization_id, kind, active, lower(name), id);
CREATE FUNCTION private.party_contact_version() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.name IS DISTINCT FROM OLD.name AND NEW.version = OLD.version THEN
    NEW.version := OLD.version + 1;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER party_contact_version BEFORE UPDATE ON public.inventory_parties
FOR EACH ROW EXECUTE FUNCTION private.party_contact_version();
REVOKE ALL ON FUNCTION private.party_contact_version() FROM PUBLIC,anon,authenticated;

CREATE TABLE public.party_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), organization_id UUID NOT NULL, party_id UUID NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('OPENING','SALE','BILL')), amount_minor BIGINT NOT NULL CHECK(amount_minor BETWEEN 1 AND 99999999999999),
  business_date DATE NOT NULL, due_date DATE, reference TEXT NOT NULL DEFAULT '' CHECK(length(reference)<=100),
  note TEXT NOT NULL DEFAULT '' CHECK(length(note)<=500), created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), voided_at TIMESTAMPTZ, void_reason TEXT,
  voided_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  CHECK(due_date IS NULL OR due_date>=business_date), CHECK((voided_at IS NULL)=(void_reason IS NULL)),
  UNIQUE(organization_id,party_id,id), FOREIGN KEY(organization_id,party_id) REFERENCES public.inventory_parties(organization_id,id)
);
CREATE INDEX party_document_page ON public.party_documents(organization_id,party_id,created_at DESC,id DESC);
CREATE TABLE public.party_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), organization_id UUID NOT NULL, party_id UUID NOT NULL,
  amount_minor BIGINT NOT NULL CHECK(amount_minor BETWEEN 1 AND 99999999999999), opening BOOLEAN NOT NULL DEFAULT false,
  account_id UUID, business_date DATE NOT NULL, reference TEXT NOT NULL DEFAULT '' CHECK(length(reference)<=100),
  note TEXT NOT NULL DEFAULT '' CHECK(length(note)<=500), created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), voided_at TIMESTAMPTZ, void_reason TEXT,
  voided_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  CHECK(opening=(account_id IS NULL)), CHECK((voided_at IS NULL)=(void_reason IS NULL)),
  UNIQUE(organization_id,id), UNIQUE(organization_id,party_id,id),
  FOREIGN KEY(organization_id,party_id) REFERENCES public.inventory_parties(organization_id,id),
  FOREIGN KEY(account_id,organization_id) REFERENCES public.payment_accounts(id,organization_id)
);
CREATE INDEX party_payment_page ON public.party_payments(organization_id,party_id,created_at DESC,id DESC);
CREATE TABLE public.party_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), organization_id UUID NOT NULL, party_id UUID NOT NULL,
  payment_id UUID NOT NULL, document_id UUID, inventory_document_id UUID, amount_minor BIGINT NOT NULL CHECK(amount_minor>0),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  voided_at TIMESTAMPTZ, void_reason TEXT, voided_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  FOREIGN KEY(organization_id,party_id,payment_id) REFERENCES public.party_payments(organization_id,party_id,id),
  FOREIGN KEY(organization_id,party_id,document_id) REFERENCES public.party_documents(organization_id,party_id,id),
  FOREIGN KEY(organization_id,inventory_document_id) REFERENCES public.inventory_documents(organization_id,id),
  CHECK (num_nonnulls(document_id, inventory_document_id) = 1),
  CHECK ((voided_at IS NULL) = (void_reason IS NULL))
);
CREATE INDEX party_allocation_payment ON public.party_allocations(organization_id,payment_id);
CREATE INDEX party_allocation_document ON public.party_allocations(organization_id,document_id);
CREATE INDEX party_allocation_inventory ON public.party_allocations(organization_id,inventory_document_id)
  WHERE inventory_document_id IS NOT NULL AND voided_at IS NULL;
CREATE TABLE public.party_operations (
  organization_id UUID NOT NULL REFERENCES public.organizations(id), operation UUID NOT NULL, actor UUID NOT NULL,
  intent JSONB NOT NULL, result JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY(organization_id,operation)
);
ALTER TABLE public.account_ledger_entries ADD COLUMN party_payment_id UUID;
ALTER TABLE public.account_ledger_entries
  ADD CONSTRAINT account_ledger_party_payment_fk
    FOREIGN KEY(organization_id,party_payment_id) REFERENCES public.party_payments(organization_id,id),
  ADD CONSTRAINT account_ledger_party_source_check
    CHECK(party_payment_id IS NULL OR num_nonnulls(transaction_id, transfer_id, inventory_payment_id) = 0),
  ADD CONSTRAINT account_ledger_party_type_check
    CHECK((party_payment_id IS NOT NULL) = (entry_type IN ('CUSTOMER_RECEIPT','SUPPLIER_PAYMENT','PARTY_REVERSAL'))),
  DROP CONSTRAINT account_ledger_entries_entry_type_check,
  ADD CONSTRAINT account_ledger_entries_entry_type_check CHECK(entry_type IN (
    'OPENING_BALANCE','INCOME','EXPENSE','CAPITAL','INVESTMENT','WITHDRAWAL','ADJUSTMENT','TRANSFER_IN','TRANSFER_OUT','REVERSAL',
    'INVENTORY_RECEIPT','INVENTORY_PAYMENT','CUSTOMER_RECEIPT','SUPPLIER_PAYMENT','PARTY_REVERSAL'));
CREATE UNIQUE INDEX account_ledger_party_posting ON public.account_ledger_entries(party_payment_id,entry_type) WHERE party_payment_id IS NOT NULL;

CREATE FUNCTION private.party_role(shop uuid) RETURNS text
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT private.get_org_role(shop)
  WHERE private.get_org_role(shop) IN ('OWNER','MANAGER')
    AND private.current_user_meets_mfa_requirement();
$$;

DO $$ DECLARE tab text; BEGIN
  FOREACH tab IN ARRAY ARRAY['party_documents','party_payments','party_allocations','party_operations'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',tab);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated',tab);
  END LOOP;
END $$;

-- Existing stock reads still expose only the balance. Allocation rows stay private.
CREATE FUNCTION private.inventory_credit_applied(shop uuid, document uuid) RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(sum(a.amount_minor), 0)::bigint
  FROM public.party_allocations a
  JOIN public.party_payments p ON p.organization_id=a.organization_id AND p.id=a.payment_id
  WHERE a.organization_id=shop AND a.inventory_document_id=document
    AND a.voided_at IS NULL AND p.voided_at IS NULL
    AND private.is_org_member(shop) AND private.current_user_meets_mfa_requirement();
$$;
REVOKE ALL ON FUNCTION private.inventory_credit_applied(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.inventory_credit_applied(uuid,uuid) TO authenticated;

CREATE OR REPLACE VIEW public.inventory_document_balances WITH (security_invoker = true) AS
SELECT d.organization_id, d.id, d.document_number, d.kind, d.business_date, d.due_date,
       d.party_id, d.reference, d.note, d.total_paisa, d.cogs_paisa,
       coalesce(p.paid_paisa, 0)::bigint AS paid_paisa,
       CASE WHEN d.kind IN ('sale', 'purchase') AND r.id IS NULL
            THEN d.total_paisa - coalesce(p.paid_paisa, 0)::bigint - credit.applied
            ELSE 0 END AS due_paisa,
       r.id AS reversal_id, r.business_date AS reversed_on, r.reason AS reversal_reason, p.payment_revision,
       credit.applied AS advance_applied_paisa
FROM public.inventory_documents d
LEFT JOIN public.inventory_document_reversals r ON r.organization_id = d.organization_id AND r.document_id = d.id
LEFT JOIN LATERAL (
  SELECT sum(CASE WHEN reverses_payment_id IS NULL THEN amount_paisa ELSE -amount_paisa END) AS paid_paisa,
         count(*) AS payment_revision
  FROM public.inventory_payments
  WHERE organization_id = d.organization_id AND document_id = d.id
) p ON true
CROSS JOIN LATERAL (SELECT private.inventory_credit_applied(d.organization_id,d.id) AS applied) credit;

CREATE FUNCTION private.party_guard_stock_reversal() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF private.inventory_credit_applied(NEW.organization_id,NEW.document_id) > 0 THEN
    RAISE EXCEPTION 'Unapply the ledger payments in the party statement before reversing this stock document';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER party_guard_stock_reversal BEFORE INSERT ON public.inventory_document_reversals
FOR EACH ROW EXECUTE FUNCTION private.party_guard_stock_reversal();

CREATE FUNCTION private.party_guard_archived_stock_contact() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.inventory_parties
      WHERE organization_id=NEW.organization_id AND id=NEW.party_id AND NOT active) THEN
    RAISE EXCEPTION 'Restore this contact before recording stock activity';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER party_guard_archived_stock_contact BEFORE INSERT ON public.inventory_documents
FOR EACH ROW EXECUTE FUNCTION private.party_guard_archived_stock_contact();
-- A payment reversal can reopen a settled document. Keep archived books settled.
CREATE FUNCTION private.party_guard_archived_payment_reversal() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.reverses_payment_id IS NOT NULL AND NEW.document_reversal_id IS NULL
    AND EXISTS (
      SELECT 1 FROM public.inventory_documents d
      JOIN public.inventory_parties c ON c.organization_id=d.organization_id AND c.id=d.party_id
      WHERE d.organization_id=NEW.organization_id AND d.id=NEW.document_id AND NOT c.active
    ) THEN
    RAISE EXCEPTION 'Restore this contact before reversing its payment';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER party_guard_archived_payment_reversal BEFORE INSERT ON public.inventory_payments
FOR EACH ROW EXECUTE FUNCTION private.party_guard_archived_payment_reversal();
REVOKE ALL ON FUNCTION private.party_guard_archived_payment_reversal() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION private.party_guard_stock_reversal(),private.party_guard_archived_stock_contact()
  FROM PUBLIC,anon,authenticated;

CREATE VIEW private.party_document_balances WITH(security_invoker=true) AS
  SELECT d.id,d.organization_id,d.party_id,d.kind,d.amount_minor,d.business_date,d.due_date,
    d.reference,d.note,d.created_at,d.voided_at,d.void_reason,false AS stock_linked,
    d.amount_minor-COALESCE((SELECT sum(a.amount_minor) FROM public.party_allocations a
      JOIN public.party_payments p ON p.organization_id=a.organization_id AND p.id=a.payment_id
      WHERE a.organization_id=d.organization_id AND a.document_id=d.id AND a.voided_at IS NULL AND p.voided_at IS NULL),0)::bigint AS remaining_minor,
    0::bigint AS stock_applied_minor
  FROM public.party_documents d
  UNION ALL
  SELECT d.id,d.organization_id,d.party_id,CASE d.kind WHEN 'sale' THEN 'SALE' ELSE 'BILL' END,d.total_paisa,
    d.business_date,d.due_date,coalesce(d.reference,'#'||d.document_number::text),coalesce(d.note,''),d.business_date::timestamptz,
    d.reversed_on::timestamptz,d.reversal_reason,true,d.due_paisa,d.advance_applied_paisa
  FROM public.inventory_document_balances d
  WHERE d.kind IN ('sale','purchase') AND d.party_id IS NOT NULL;

CREATE VIEW private.party_payment_balances WITH(security_invoker=true) AS
  SELECT p.*, p.amount_minor-COALESCE((SELECT sum(a.amount_minor) FROM public.party_allocations a
    LEFT JOIN public.party_documents d ON d.organization_id=a.organization_id AND d.id=a.document_id
    WHERE a.organization_id=p.organization_id AND a.payment_id=p.id AND a.voided_at IS NULL AND d.voided_at IS NULL),0)::bigint AS remaining_minor
  FROM public.party_payments p;
REVOKE ALL ON private.party_document_balances,private.party_payment_balances FROM PUBLIC,anon,authenticated;
CREATE FUNCTION private.party_amount(value TEXT) RETURNS BIGINT LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
BEGIN
  IF value IS NULL OR value !~ '^[0-9]{1,14}$' OR value::BIGINT<=0 THEN RAISE EXCEPTION 'Enter a positive amount with at most two decimal places'; END IF;
  RETURN value::BIGINT;
END $$;
CREATE FUNCTION private.party_today(shop UUID) RETURNS DATE LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT private.inventory_today(shop);
$$;
CREATE FUNCTION private.party_date(shop UUID,value TEXT) RETURNS DATE LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE result DATE;
BEGIN
  IF value IS NULL OR value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RAISE EXCEPTION 'Choose a valid business date'; END IF;
  result:=value::DATE;
  IF result>private.party_today(shop) THEN RAISE EXCEPTION 'Business date cannot be in the future'; END IF;
  RETURN result;
END $$;
CREATE FUNCTION private.party_contact_json(c public.inventory_parties) RETURNS JSONB LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT jsonb_build_object('id',c.id,'kind',CASE c.kind WHEN 'customer' THEN 'CUSTOMER' ELSE 'SUPPLIER' END,'name',c.name,'phone',c.phone,'notes',c.notes,'active',c.active,'version',c.version,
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
  delta:=p.amount_minor*CASE WHEN party_kind='customer' THEN 1 ELSE -1 END*CASE WHEN reverse THEN -1 ELSE 1 END;
  UPDATE public.payment_accounts SET balance_paisa=balance_paisa+delta,current_balance=(balance_paisa+delta)::NUMERIC/100
    WHERE id=p.account_id AND organization_id=p.organization_id AND (is_active OR reverse)
      AND (balance_paisa::NUMERIC+delta) BETWEEN -9007199254740991 AND 9007199254740991
    RETURNING balance_paisa INTO balance;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment account is unavailable, inactive or exceeds the supported balance'; END IF;
  INSERT INTO public.account_ledger_entries(organization_id,account_id,party_payment_id,entry_type,amount_paisa,balance_after_paisa,business_date,created_by)
    VALUES(p.organization_id,p.account_id,p.id,CASE WHEN reverse THEN 'PARTY_REVERSAL' WHEN party_kind='customer' THEN 'CUSTOMER_RECEIPT' ELSE 'SUPPLIER_PAYMENT' END,
      delta,balance,CASE WHEN reverse THEN private.party_today(p.organization_id) ELSE p.business_date END,auth.uid());
END $$;
REVOKE ALL ON FUNCTION private.party_role(UUID),private.party_amount(TEXT),private.party_today(UUID),private.party_date(UUID,TEXT),
  private.party_contact_json(public.inventory_parties),private.party_cash(public.party_payments,TEXT,BOOLEAN) FROM PUBLIC,anon,authenticated;

COMMIT;
